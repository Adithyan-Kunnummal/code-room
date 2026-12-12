import { describe, expect, it, vi } from 'vitest'
import request from 'supertest'
import { pino } from 'pino'
import type * as Y from 'yjs'
import type { Document } from '@hocuspocus/server'
import { createApp } from '../src/app.ts'
import { SANDBOX_LIMITS } from '../src/execute.ts'
import type { PistonClient, PistonRequest, PistonStage } from '../src/piston.ts'
import { runState, setRunState } from '../src/roomDoc.ts'
import { ROOM, roomDoc, seedStore } from './helpers.ts'

const stage = (over: Partial<PistonStage> = {}): PistonStage => ({
    stdout: '',
    stderr: '',
    output: '',
    code: 0,
    signal: null,
    ...over,
})

function setup(opts: { perMinute?: number; execute?: PistonClient['execute']; doc?: Y.Doc | null; adminToken?: string } = {}) {
    const calls: PistonRequest[] = []
    const piston: PistonClient = {
        runtimes: async () => [
            { language: 'javascript', version: '20.11.1', aliases: ['node-javascript', 'js'] },
            { language: 'python', version: '3.12.0', aliases: ['py'] },
        ],
        execute:
            opts.execute ??
            (async (body) => {
                calls.push(body)
                return { ok: true, run: stage({ stdout: '1\n', stderr: '2\n', output: '1\n2\n' }) }
            }),
        health: async () => true,
    }
    const store = seedStore('', { 'good-1': 'editor', 'good-a': 'editor', 'good-b': 'editor', 'good-v': 'viewer' })
    const doc = opts.doc === undefined ? roomDoc({ 'main.js': 'console.log(1)', 'util.js': 'x' }) : opts.doc
    const app = createApp({
        verify: async (token) => (token.startsWith('good') ? { id: token, name: `User ${token}` } : null),
        piston,
        store,
        getDocument: (id) => (id === ROOM && doc ? (doc as Document) : undefined),
        logger: pino({ level: 'silent' }),
        corsOrigins: ['http://localhost:5173'],
        rateLimits: { perMinute: opts.perMinute ?? 10 },
        adminToken: opts.adminToken,
    })
    return { app, calls, store, doc }
}

const body = { roomId: ROOM }
const auth = (user = 'good-1') => ({ Authorization: `Bearer ${user}` })

describe('POST /execute', () => {
    it('rejects requests without a valid token', async () => {
        const { app } = setup()
        await request(app).post('/execute').send(body).expect(401)
        await request(app).post('/execute').set(auth('bad')).send(body).expect(401)
    })

    it('rejects non-members and viewers', async () => {
        const { app } = setup()
        await request(app).post('/execute').set(auth('good-stranger')).send(body).expect(403)
        await request(app).post('/execute').set(auth('good-v')).send(body).expect(403)
    })

    it('runs the room files from the live doc, entry first', async () => {
        const { app, calls, store } = setup()
        const res = await request(app).post('/execute').set(auth()).send({ ...body, stdin: 'in', args: ['a'] }).expect(200)
        expect(res.body).toMatchObject({ stdout: '1\n', stderr: '2\n', exitCode: 0, signal: null, runId: 'run-1' })
        expect(calls[0]!.files.map((f) => f.name)).toEqual(['main.js', 'util.js'])
        expect(calls[0]).toMatchObject({ stdin: 'in', args: ['a'], language: 'javascript', version: '20.11.1' })
        expect(store.runs[0]).toMatchObject({ userId: 'good-1', kind: 'run', stdout: '1\n' })
    })

    it('shares the run state with the room', async () => {
        const { app, doc } = setup()
        await request(app).post('/execute').set(auth()).send(body).expect(200)
        const run = runState(doc!) as { status?: string; by?: string; result?: string }
        expect(run).toMatchObject({ status: 'done', by: 'User good-1' })
        expect(JSON.parse(run.result!)).toMatchObject({ stdout: '1\n' })
    })

    it('refuses a second run while one is in progress', async () => {
        const { app, doc } = setup()
        setRunState(doc!, { status: 'running', startedAt: Date.now() })
        await request(app).post('/execute').set(auth()).send(body).expect(409)
        setRunState(doc!, { status: 'running', startedAt: Date.now() - 60_000 }) // stale
        await request(app).post('/execute').set(auth()).send(body).expect(200)
    })

    it('needs the room to be open', async () => {
        const { app } = setup({ doc: null })
        const res = await request(app).post('/execute').set(auth()).send(body).expect(409)
        expect(res.body.error).toMatch(/Open the room/)
    })

    it('ignores client-supplied sandbox limits and files', async () => {
        const { app, calls } = setup()
        await request(app)
            .post('/execute')
            .set(auth())
            .send({ ...body, run_timeout: 999999, files: [{ content: 'evil' }] })
            .expect(200)
        expect(calls[0]).toMatchObject(SANDBOX_LIMITS)
        expect(calls[0]!.files[0]!.content).toBe('console.log(1)')
    })

    it('rejects languages that are not installed', async () => {
        const { app } = setup({ doc: roomDoc({ 'main.go': 'package main' }, 'go') })
        const res = await request(app).post('/execute').set(auth()).send(body).expect(400)
        expect(res.body.error).toMatch(/not installed/)
    })

    it('rejects oversized projects', async () => {
        const { app } = setup({ doc: roomDoc({ 'main.js': 'x'.repeat(101 * 1024) }) })
        await request(app).post('/execute').set(auth()).send(body).expect(400)
    })

    it('passes through Piston error messages', async () => {
        const { app } = setup({ execute: async () => ({ ok: false, status: 400, message: 'runtime is unknown' }) })
        const res = await request(app).post('/execute').set(auth()).send(body).expect(400)
        expect(res.body.error).toBe('runtime is unknown')
    })

    it('truncates huge output', async () => {
        const { app } = setup({ execute: async () => ({ ok: true, run: stage({ stdout: 'x'.repeat(100_000) }) }) })
        const res = await request(app).post('/execute').set(auth()).send(body).expect(200)
        expect(res.body.stdout.length).toBeLessThan(70_000)
        expect(res.body.stdout).toMatch(/truncated at 64 KB/)
    })

    it('rate limits per user', async () => {
        const { app } = setup({ perMinute: 2 })
        const send = (user: string) => request(app).post('/execute').set(auth(user)).send(body)
        await send('good-a').expect(200)
        await send('good-a').expect(200)
        const limited = await send('good-a').expect(429)
        expect(limited.headers['retry-after'] ?? limited.headers['ratelimit']).toBeDefined()
        await send('good-b').expect(200)
    })

    it('opens the circuit breaker after repeated runner failures', async () => {
        const execute = vi.fn<PistonClient['execute']>(async () => {
            throw new Error('ECONNREFUSED')
        })
        const { app } = setup({ execute, perMinute: 100 })
        for (let i = 0; i < 5; i++) await request(app).post('/execute').set(auth()).send(body).expect(502)
        await request(app).post('/execute').set(auth()).send(body).expect(503)
        expect(execute).toHaveBeenCalledTimes(5)
    })

    it('reports a killed process', async () => {
        const { app } = setup({ execute: async () => ({ ok: true, run: stage({ code: null, signal: 'SIGKILL' }) }) })
        const res = await request(app).post('/execute').set(auth()).send(body).expect(200)
        expect(res.body).toMatchObject({ exitCode: null, signal: 'SIGKILL' })
    })
})

describe('GET /runtimes', () => {
    it('lists supported languages installed in Piston', async () => {
        const { app } = setup()
        const res = await request(app).get('/runtimes').set(auth()).expect(200)
        expect(res.body.map((r: { id: string }) => r.id)).toEqual(['javascript', 'python'])
        expect(res.body[0]).toMatchObject({ ext: 'js', version: '20.11.1' })
    })
})

describe('POST /tests', () => {
    it('runs the hidden suite and reports pass/fail per case', async () => {
        // Simulate Piston by echoing marker lines for each case.
        const execute: PistonClient['execute'] = async (req) => {
            const marker = /(__CASE_[0-9a-f]+__)/.exec(req.files[0]!.content)![1]!
            const lines = ['own output', ...[0, 1, 2, 3, 4].map((i) => `${marker}${JSON.stringify({ i, ok: i !== 2 })}`)]
            return { ok: true, run: stage({ stdout: lines.join('\n') }) }
        }
        const { app, store } = setup({ execute, doc: roomDoc({ 'solution.js': 'function twoSum(){}' }, 'javascript', 'two-sum') })
        const res = await request(app).post('/tests').set(auth()).send(body).expect(200)
        expect(res.body.tests).toMatchObject({ passed: 4, total: 5 })
        expect(res.body.stdout).toBe('own output')
        expect(res.body.tests.cases[2]).toMatchObject({ ok: false })
        expect(JSON.stringify(res.body)).not.toContain('"expected"')
        expect(store.runs[0]!.kind).toBe('tests')
    })

    it('needs a template', async () => {
        const { app } = setup()
        await request(app).post('/tests').set(auth()).send(body).expect(400)
    })
})

describe('misc routes', () => {
    it('health, config and templates', async () => {
        const { app } = setup()
        await request(app).get('/health').expect(200, { ok: true, piston: 'up' })
        await request(app).get('/config').expect(200, { ai: false, huddle: false })
        const t = await request(app).get('/templates').expect(200)
        expect(t.body[0]).toMatchObject({ id: 'two-sum', testCount: 5 })
        expect(JSON.stringify(t.body)).not.toContain('expected')
    })

    it('admin metrics need the admin token', async () => {
        const { app } = setup({ adminToken: 'a'.repeat(20) })
        await request(app).post('/execute').set(auth()).send(body).expect(200)
        await request(app).get('/admin/metrics').expect(401)
        const res = await request(app).get('/admin/metrics').set('Authorization', `Bearer ${'a'.repeat(20)}`).expect(200)
        expect(res.body).toMatchObject({ runs: 1, breaker: 'closed' })
        expect(res.body.languages.javascript.runs).toBe(1)
        await request(setup().app).get('/admin/metrics').expect(404)
    })
})
