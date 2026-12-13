import { Router, type Request, type Response } from 'express'
import { rateLimit } from 'express-rate-limit'
import pLimit from 'p-limit'
import { z } from 'zod'
import { requireAuth, type VerifyToken } from './auth.ts'
import type { PistonClient, PistonStage } from './piston.ts'

/** Languages the client can request. Extend this when the client adds a language picker. */
export const ALLOWED_LANGUAGES = ['javascript'] as const

/** Limits are set by the server; any values the client sends are ignored. */
export const SANDBOX_LIMITS = {
    run_timeout: 3000,
    compile_timeout: 10_000,
    run_memory_limit: 128 * 1024 * 1024,
    compile_memory_limit: 256 * 1024 * 1024,
}

const MAX_TOTAL_BYTES = 100 * 1024

export const ExecuteBody = z
    .object({
        language: z.enum(ALLOWED_LANGUAGES),
        version: z.string().max(32).optional(),
        files: z
            .array(z.object({ name: z.string().max(100).optional(), content: z.string() }))
            .min(1)
            .max(10),
        stdin: z.string().max(10 * 1024).optional(),
    })
    .refine(
        (b) => b.files.reduce((n, f) => n + Buffer.byteLength(f.content), 0) <= MAX_TOTAL_BYTES,
        { message: 'Files exceed 100 KB in total.', path: ['files'] }
    )

export interface ExecuteResult {
    stdout: string
    stderr: string
    output: string
    exitCode: number | null
    signal: string | null
    compile?: { stdout: string; stderr: string; code: number | null }
    durationMs: number
}

export interface ExecuteOptions {
    verify: VerifyToken
    piston: PistonClient
    perMinute?: number
    perDay?: number
    concurrency?: number
}

export function toExecuteResult(run: PistonStage, compile: PistonStage | undefined, durationMs: number): ExecuteResult {
    const result: ExecuteResult = {
        stdout: run.stdout ?? '',
        stderr: run.stderr ?? '',
        output: run.output ?? '',
        exitCode: run.code,
        signal: run.signal,
        durationMs,
    }
    if (compile) result.compile = { stdout: compile.stdout, stderr: compile.stderr, code: compile.code }
    return result
}

export function createExecuteRouter({ verify, piston, perMinute = 10, perDay = 200, concurrency = 4 }: ExecuteOptions) {
    const router = Router()
    const queue = pLimit(concurrency)

    const limiter = (limit: number, windowMs: number, label: string) =>
        rateLimit({
            windowMs,
            limit,
            standardHeaders: 'draft-8',
            legacyHeaders: false,
            // Runs after requireAuth, so the user is always set
            keyGenerator: (req) => req.user!.id,
            message: { error: `Rate limit reached (${limit} runs per ${label}). Try again later.` },
        })

    router.post(
        '/execute',
        requireAuth(verify),
        limiter(perMinute, 60_000, 'minute'),
        limiter(perDay, 24 * 60 * 60_000, 'day'),
        async (req: Request, res: Response) => {
            const parsed = ExecuteBody.safeParse(req.body)
            if (!parsed.success) {
                res.status(400).json({ error: z.prettifyError(parsed.error) })
                return
            }
            const body = parsed.data

            let runtimes
            try {
                runtimes = (await piston.runtimes()).filter(
                    (r) => r.language === body.language || r.aliases.includes(body.language)
                )
            } catch (error) {
                req.log.error({ err: error }, 'piston runtimes unavailable')
                res.status(502).json({ error: 'Code runner is unavailable.' })
                return
            }

            const runtime = body.version ? runtimes.find((r) => r.version === body.version) : runtimes[0]
            if (!runtime) {
                res.status(400).json({
                    error: `${body.language}${body.version ? ` ${body.version}` : ''} is not installed on the code runner.`,
                })
                return
            }

            const started = Date.now()
            try {
                const result = await queue(() =>
                    piston.execute({
                        language: body.language,
                        version: runtime.version,
                        files: body.files,
                        stdin: body.stdin ?? '',
                        ...SANDBOX_LIMITS,
                    })
                )
                const durationMs = Date.now() - started

                if (!result.ok) {
                    res.status(result.status >= 500 ? 502 : 400).json({ error: result.message })
                    return
                }

                const out = toExecuteResult(result.run, result.compile, durationMs)
                req.log.info(
                    { userId: req.user!.id, language: body.language, durationMs, exitCode: out.exitCode, signal: out.signal },
                    'execute'
                )
                res.json(out)
            } catch (error) {
                req.log.error({ err: error }, 'execute failed')
                res.status(502).json({ error: 'Code runner is unavailable.' })
            }
        }
    )

    return router
}
