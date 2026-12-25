import { Router, type Request, type Response } from 'express'
import { rateLimit } from 'express-rate-limit'
import pLimit from 'p-limit'
import { z } from 'zod'
import type { Document } from '@hocuspocus/server'
import { requireAuth, type VerifyToken } from './auth.ts'
import type { PistonClient, PistonRuntime, PistonStage } from './piston.ts'
import type { RoomStore } from './roomStore.ts'
import { LANGUAGES, languageInfo } from './languages.ts'
import { language as docLanguage, runFiles, runState, setRunState } from './roomDoc.ts'
import { buildHarness, findTemplate, parseHarness, templateLanguage } from './templates.ts'
import { CircuitBreaker, Metrics, truncateOutput } from './observability.ts'

/** Limits are set by the server; any values the client sends are ignored. */
export const SANDBOX_LIMITS = {
    run_timeout: 3000,
    compile_timeout: 10_000,
    run_memory_limit: 128 * 1024 * 1024,
    compile_memory_limit: 256 * 1024 * 1024,
}

const MAX_TOTAL_BYTES = 100 * 1024
/** A run still marked "running" after this long is treated as abandoned. */
const STALE_RUN_MS = 30_000

const RoomBody = z.object({ roomId: z.uuid() })

export const ExecuteBody = RoomBody.extend({
    stdin: z.string().max(10 * 1024).optional(),
    args: z.array(z.string().max(200)).max(20).optional(),
})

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
    store: RoomStore
    getDocument: (roomId: string) => Document | undefined
    metrics?: Metrics
    breaker?: CircuitBreaker
    perMinute?: number
    perDay?: number
    concurrency?: number
}

export function toExecuteResult(run: PistonStage, compile: PistonStage | undefined, durationMs: number): ExecuteResult {
    const result: ExecuteResult = {
        stdout: truncateOutput(run.stdout ?? ''),
        stderr: truncateOutput(run.stderr ?? ''),
        output: truncateOutput(run.output ?? ''),
        exitCode: run.code,
        signal: run.signal,
        durationMs,
    }
    if (compile) {
        result.compile = { stdout: truncateOutput(compile.stdout), stderr: truncateOutput(compile.stderr), code: compile.code }
    }
    return result
}

class HttpError extends Error {
    constructor(
        public status: number,
        message: string
    ) {
        super(message)
    }
}

export function createExecuteRouter({
    verify,
    piston,
    store,
    getDocument,
    metrics = new Metrics(),
    breaker = new CircuitBreaker(),
    perMinute = 10,
    perDay = 200,
    concurrency = 4,
}: ExecuteOptions) {
    const router = Router()
    const queue = pLimit(concurrency)
    const auth = requireAuth(verify)

    const limiter = (limit: number, windowMs: number, label: string) =>
        rateLimit({
            windowMs,
            limit,
            standardHeaders: 'draft-8',
            legacyHeaders: false,
            // Runs after requireAuth, so the user is always set
            keyGenerator: (req) => req.user!.id,
            handler: (_req, res, _next, options) => {
                metrics.reject('rateLimited')
                res.status(options.statusCode).json({ error: `Rate limit reached (${limit} runs per ${label}). Try again later.` })
            },
        })
    const limits = [limiter(perMinute, 60_000, 'minute'), limiter(perDay, 24 * 60 * 60_000, 'day')]

    async function installed(lang: string): Promise<PistonRuntime | undefined> {
        const runtimes = await piston.runtimes()
        return runtimes.find((r) => r.language === lang || r.aliases.includes(lang))
    }

    /** Membership, live doc, and single-run checks shared by /execute and /tests. */
    async function prepare(req: Request, roomId: string) {
        const role = await store.getRole(roomId, req.user!.id)
        if (!role) throw new HttpError(403, 'You are not a member of this room.')
        if (role === 'viewer') throw new HttpError(403, 'Viewers cannot run code.')

        const document = getDocument(roomId)
        if (!document) throw new HttpError(409, 'Open the room before running code.')

        const run = runState(document)
        if (run.status === 'running' && Date.now() - (run.startedAt ?? 0) < STALE_RUN_MS) {
            throw new HttpError(409, 'Someone in the room is already running code.')
        }

        const files = runFiles(document)
        const total = files.reduce((n, f) => n + Buffer.byteLength(f.content), 0)
        if (files.length === 0) throw new HttpError(400, 'The room has no files.')
        if (files.length > 20 || total > MAX_TOTAL_BYTES) throw new HttpError(400, 'Project exceeds 20 files or 100 KB.')

        const lang = docLanguage(document)
        if (!LANGUAGES.some((l) => l.id === lang)) throw new HttpError(400, `${lang} is not supported.`)

        let runtime: PistonRuntime | undefined
        try {
            runtime = await installed(lang)
        } catch (error) {
            req.log.error({ err: error }, 'piston runtimes unavailable')
            throw new HttpError(502, 'Code runner is unavailable.')
        }
        if (!runtime) throw new HttpError(400, `${languageInfo(lang).label} is not installed on the code runner.`)
        return { document, files, lang, runtime }
    }

    async function callPiston(lang: string, version: string, files: { name: string; content: string }[], stdin: string, args: string[]) {
        if (!breaker.canRequest()) {
            metrics.reject('breakerOpen')
            throw new HttpError(503, 'Code runner is temporarily unavailable. Try again in a minute.')
        }
        const started = Date.now()
        try {
            const result = await queue(() =>
                piston.execute({ language: lang, version, files, stdin, args, ...SANDBOX_LIMITS })
            )
            breaker.success()
            const durationMs = Date.now() - started
            if (!result.ok) {
                metrics.record(lang, durationMs, 'error')
                throw new HttpError(result.status >= 500 ? 502 : 400, result.message)
            }
            const out = toExecuteResult(result.run, result.compile, durationMs)
            metrics.record(lang, durationMs, out.signal === 'SIGKILL' ? 'timeout' : out.exitCode === 0 ? 'ok' : 'error')
            return out
        } catch (error) {
            if (error instanceof HttpError) throw error
            breaker.failure()
            metrics.record(lang, Date.now() - started, 'error')
            throw new HttpError(502, 'Code runner is unavailable.')
        }
    }

    function sendError(req: Request, res: Response, error: unknown) {
        if (error instanceof HttpError) {
            res.status(error.status).json({ error: error.message })
            return
        }
        req.log.error({ err: error }, 'run failed')
        res.status(500).json({ error: 'Internal server error.' })
    }

    router.get('/runtimes', auth, async (req, res) => {
        try {
            const runtimes = await piston.runtimes()
            const available = LANGUAGES.flatMap((l) => {
                const r = runtimes.find((rt) => rt.language === l.id || rt.aliases.includes(l.id))
                return r ? [{ ...l, version: r.version }] : []
            })
            res.json(available)
        } catch (error) {
            req.log.error({ err: error }, 'piston runtimes unavailable')
            res.status(502).json({ error: 'Code runner is unavailable.' })
        }
    })

    router.post('/execute', auth, ...limits, async (req: Request, res: Response) => {
        const parsed = ExecuteBody.safeParse(req.body)
        if (!parsed.success) {
            metrics.reject('invalid')
            res.status(400).json({ error: z.prettifyError(parsed.error) })
            return
        }
        const { roomId, stdin = '', args = [] } = parsed.data
        let document: Document | undefined
        try {
            const prep = await prepare(req, roomId)
            document = prep.document
            const files = prep.files.map(({ name, content }) => ({ name, content }))
            setRunState(document, { status: 'running', kind: 'run', by: req.user!.name, startedAt: Date.now() })

            const result = await callPiston(prep.lang, prep.runtime.version, files, stdin, args)
            const runId = await store
                .insertRun({
                    roomId, userId: req.user!.id, kind: 'run', language: prep.lang, version: prep.runtime.version,
                    files, stdin, stdout: result.stdout, stderr: result.stderr, exitCode: result.exitCode,
                    signal: result.signal, durationMs: result.durationMs,
                })
                .catch((error) => {
                    req.log.error({ err: error }, 'run history insert failed')
                    return null
                })
            setRunState(document, { status: 'done', kind: 'run', by: req.user!.name, finishedAt: Date.now(), runId, result: JSON.stringify(result) })
            req.log.info({ userId: req.user!.id, language: prep.lang, durationMs: result.durationMs, exitCode: result.exitCode, signal: result.signal }, 'execute')
            res.json({ ...result, runId })
        } catch (error) {
            if (document && error instanceof HttpError && error.status !== 409) {
                setRunState(document, { status: 'done', kind: 'run', by: req.user!.name, finishedAt: Date.now(), error: error.message })
            }
            sendError(req, res, error)
        }
    })

    router.post('/tests', auth, ...limits, async (req: Request, res: Response) => {
        const parsed = RoomBody.safeParse(req.body)
        if (!parsed.success) {
            res.status(400).json({ error: z.prettifyError(parsed.error) })
            return
        }
        const { roomId } = parsed.data
        let document: Document | undefined
        try {
            const prep = await prepare(req, roomId)
            document = prep.document
            const template = findTemplate(String(document.getMap('meta').get('template') ?? ''))
            const tlang = templateLanguage(prep.lang)
            if (!template) throw new HttpError(400, 'This room has no test suite.')
            if (!tlang) throw new HttpError(400, 'Tests are available for JavaScript and Python.')

            const entry = prep.files[0]!
            const { source, marker } = buildHarness(template, tlang, entry.content)
            const files = [{ name: entry.name, content: source }, ...prep.files.slice(1).map(({ name, content }) => ({ name, content }))]
            setRunState(document, { status: 'running', kind: 'tests', by: req.user!.name, startedAt: Date.now() })

            const result = await callPiston(prep.lang, prep.runtime.version, files, '', [])
            const summary = parseHarness(result.stdout, marker, template.tests.length)
            const out = { ...result, stdout: summary.stdout, tests: { cases: summary.cases, passed: summary.passed, total: summary.total } }
            const runId = await store
                .insertRun({
                    roomId, userId: req.user!.id, kind: 'tests', language: prep.lang, version: prep.runtime.version,
                    files: prep.files.map(({ name, content }) => ({ name, content })), stdin: '', stdout: out.stdout,
                    stderr: result.stderr, exitCode: result.exitCode, signal: result.signal, durationMs: result.durationMs,
                    summary: out.tests,
                })
                .catch(() => null)
            setRunState(document, { status: 'done', kind: 'tests', by: req.user!.name, finishedAt: Date.now(), runId, result: JSON.stringify(out) })
            res.json({ ...out, runId })
        } catch (error) {
            if (document && error instanceof HttpError && error.status !== 409) {
                setRunState(document, { status: 'done', kind: 'tests', by: req.user!.name, finishedAt: Date.now(), error: error.message })
            }
            sendError(req, res, error)
        }
    })

    return router
}
