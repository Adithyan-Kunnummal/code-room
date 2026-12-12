import { Router, type Request, type Response } from 'express'
import { rateLimit } from 'express-rate-limit'
import Anthropic from '@anthropic-ai/sdk'
import { z } from 'zod'
import type { Document } from '@hocuspocus/server'
import { requireAuth, type VerifyToken } from './auth.ts'
import type { RoomStore } from './roomStore.ts'
import { language, listFiles, RUN_KEY } from './roomDoc.ts'
import { languageInfo } from './languages.ts'

export const AI_MODEL = 'claude-opus-5-5'

const ACTIONS = {
    explain: 'Explain what this code does, step by step, for a teammate who is reading it for the first time.',
    bug: 'Find bugs or edge cases this code gets wrong. For each one, say where it is, why it is wrong, and how to fix it.',
    tests: 'Write unit tests for this code in the same language. Use only the standard library unless the project already uses a test framework.',
    fix: 'The last run failed. Explain the cause of the error and give the corrected code.',
    ask: 'Answer the question.',
} as const

const AiBody = z.object({
    roomId: z.uuid(),
    messageId: z.uuid(),
    action: z.enum(Object.keys(ACTIONS) as [keyof typeof ACTIONS, ...(keyof typeof ACTIONS)[]]),
    fileId: z.string().max(64).optional(),
    selection: z.string().max(20_000).optional(),
    prompt: z.string().max(4000).optional(),
})

// Stable across requests so the prefix can be cached.
const SYSTEM_PROMPT = `You are the pair programmer inside CodeRoom, a collaborative code editor. Several people share the room and all of them read your answer in the room chat.

Keep answers focused and practical. Use Markdown. Put code in fenced blocks with the language name. When you propose a change to the current file, put the complete updated file in the last code block of your answer, so it can be applied with one click.`

export interface AiOptions {
    verify: VerifyToken
    store: RoomStore
    getDocument: (roomId: string) => Document | undefined
    client: Anthropic | null
    perMinute?: number
    dailyTokens?: number
}

function buildPrompt(document: Document, body: z.infer<typeof AiBody>) {
    const lang = languageInfo(language(document))
    const files = listFiles(document)
    const current = files.find((f) => f.id === body.fileId) ?? files[0]
    const parts: string[] = [`Language: ${lang.label}`]

    for (const f of files) {
        parts.push(`<file name="${f.name}"${f.id === current?.id ? ' current="true"' : ''}>\n${f.content}\n</file>`)
    }
    if (body.selection) parts.push(`<selection file="${current?.name ?? ''}">\n${body.selection}\n</selection>`)

    const run = document.getMap(RUN_KEY).toJSON() as { result?: string; error?: string }
    if (run.result) {
        try {
            const r = JSON.parse(run.result) as { stdout?: string; stderr?: string; exitCode?: number | null; signal?: string | null }
            parts.push(`<last_run exit_code="${r.exitCode ?? ''}" signal="${r.signal ?? ''}">\n<stdout>\n${r.stdout ?? ''}\n</stdout>\n<stderr>\n${r.stderr ?? ''}\n</stderr>\n</last_run>`)
        } catch {
            // ignore malformed run state
        }
    }

    parts.push(`Task: ${ACTIONS[body.action]}`)
    if (body.prompt) parts.push(`<question>\n${body.prompt}\n</question>`)
    return parts.join('\n\n')
}

export function createAiRouter({ verify, store, getDocument, client, perMinute = 10, dailyTokens = 200_000 }: AiOptions) {
    const router = Router()
    // shortcut: per-user daily token budget is in memory (resets on restart); move to the DB with multiple instances.
    const usage = new Map<string, { day: string; tokens: number }>()
    const today = () => new Date().toISOString().slice(0, 10)
    const used = (userId: string) => {
        const u = usage.get(userId)
        return u && u.day === today() ? u.tokens : 0
    }

    router.post(
        '/ai',
        requireAuth(verify),
        rateLimit({
            windowMs: 60_000,
            limit: perMinute,
            standardHeaders: 'draft-8',
            legacyHeaders: false,
            keyGenerator: (req) => req.user!.id,
            message: { error: `AI limit reached (${perMinute} requests per minute).` },
        }),
        async (req: Request, res: Response) => {
            if (!client) {
                res.status(503).json({ error: 'The AI assistant is not enabled on this server.' })
                return
            }
            const parsed = AiBody.safeParse(req.body)
            if (!parsed.success) {
                res.status(400).json({ error: z.prettifyError(parsed.error) })
                return
            }
            const body = parsed.data
            const user = req.user!

            const role = await store.getRole(body.roomId, user.id)
            if (!role || role === 'viewer') {
                res.status(403).json({ error: 'Only owners and editors can ask the assistant.' })
                return
            }
            if (used(user.id) >= dailyTokens) {
                res.status(429).json({ error: 'Daily AI budget used up. It resets at midnight UTC.' })
                return
            }
            const document = getDocument(body.roomId)
            if (!document) {
                res.status(409).json({ error: 'Open the room before asking the assistant.' })
                return
            }

            const stream = client.beta.messages.stream({
                model: AI_MODEL,
                max_tokens: 16000,
                // Opus 5.5 defaults to medium effort; set it explicitly.
                output_config: { effort: 'medium' },
                // Refusals are retried on a fallback model chosen by the API.
                betas: ['server-side-fallback-2026-07-01'],
                fallbacks: 'default',
                system: SYSTEM_PROMPT,
                messages: [{ role: 'user', content: buildPrompt(document, body) }],
            })

            res.status(200)
            res.setHeader('Content-Type', 'text/plain; charset=utf-8')
            res.setHeader('Cache-Control', 'no-cache')
            res.setHeader('X-Accel-Buffering', 'no')
            res.flushHeaders()

            let text = ''
            stream.on('text', (delta) => {
                text += delta
                res.write(delta)
            })
            // Stop generating (and paying) if the user closes the panel.
            res.on('close', () => {
                if (!res.writableFinished) stream.abort()
            })

            try {
                const final = await stream.finalMessage()
                const tokens = final.usage.input_tokens + final.usage.output_tokens
                usage.set(user.id, { day: today(), tokens: used(user.id) + tokens })

                if (final.stop_reason === 'refusal') {
                    const note = '\n\n_The assistant declined this request._'
                    text += note
                    res.write(note)
                } else if (final.stop_reason === 'max_tokens') {
                    const note = '\n\n_The answer was cut off at the length limit._'
                    text += note
                    res.write(note)
                }
                res.end()

                req.log.info({ userId: user.id, action: body.action, tokens, stop: final.stop_reason }, 'ai')
                if (text.trim()) {
                    await store
                        .insertAssistantMessage({
                            id: body.messageId,
                            roomId: body.roomId,
                            userId: user.id,
                            content: `**Assistant** · asked by ${user.name} (${body.action})\n\n${text}`.slice(0, 20000),
                        })
                        .catch((error) => req.log.error({ err: error }, 'assistant message insert failed'))
                }
            } catch (error) {
                if (stream.aborted) return
                let message = 'The assistant failed. Try again.'
                if (error instanceof Anthropic.RateLimitError) message = 'The assistant is busy. Try again in a minute.'
                else if (error instanceof Anthropic.AuthenticationError) message = 'The assistant is misconfigured on the server.'
                else if (error instanceof Anthropic.APIError) req.log.error({ status: error.status }, 'anthropic api error')
                else req.log.error({ err: error }, 'ai failed')
                res.write(`\n\n_${message}_`)
                res.end()
            }
        }
    )

    return router
}
