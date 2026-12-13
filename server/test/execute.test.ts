import { describe, expect, it, vi } from 'vitest'
import request from 'supertest'
import { pino } from 'pino'
import { createApp } from '../src/app.ts'
import { SANDBOX_LIMITS } from '../src/execute.ts'
import type { PistonClient, PistonRequest, PistonStage } from '../src/piston.ts'

const stage = (over: Partial<PistonStage> = {}): PistonStage => ({
    stdout: '',
    stderr: '',
    output: '',
    code: 0,
    signal: null,
    ...over,
})

function setup(opts: { perMinute?: number; execute?: PistonClient['execute'] } = {}) {
    const calls: PistonRequest[] = []
    const piston: PistonClient = {
        runtimes: async () => [{ language: 'javascript', version: '20.11.1', aliases: ['node-javascript', 'js'] }],
        execute:
            opts.execute ??
            (async (body) => {
                calls.push(body)
                return { ok: true, run: stage({ stdout: '1\n', stderr: '2\n', output: '1\n2\n' }) }
            }),
        health: async () => true,
    }
    const app = createApp({
        verify: async (token) => (token.startsWith('good') ? { id: token } : null),
        piston,
        logger: pino({ level: 'silent' }),
        corsOrigins: ['http://localhost:5173'],
        rateLimits: { perMinute: opts.perMinute ?? 10 },
    })
    return { app, calls }
}

const body = { language: 'javascript', version: '20.11.1', files: [{ content: 'console.log(1)' }] }

describe('POST /execute', () => {
    it('rejects requests without a token', async () => {
        const { app } = setup()
        await request(app).post('/execute').send(body).expect(401)
    })

    it('rejects invalid tokens', async () => {
        const { app } = setup()
        await request(app).post('/execute').set('Authorization', 'Bearer bad').send(body).expect(401)
    })

    it('returns stdout, stderr and exit code as JSON', async () => {
        const { app } = setup()
        const res = await request(app).post('/execute').set('Authorization', 'Bearer good-1').send(body).expect(200)
        expect(res.body).toMatchObject({ stdout: '1\n', stderr: '2\n', exitCode: 0, signal: null })
        expect(typeof res.body.durationMs).toBe('number')
    })

    it('ignores client-supplied sandbox limits', async () => {
        const { app, calls } = setup()
        await request(app)
            .post('/execute')
            .set('Authorization', 'Bearer good-1')
            .send({ ...body, run_timeout: 999999, run_memory_limit: -1 })
            .expect(200)
        expect(calls[0]).toMatchObject(SANDBOX_LIMITS)
    })

    it('rejects languages outside the allowlist', async () => {
        const { app } = setup()
        const res = await request(app)
            .post('/execute')
            .set('Authorization', 'Bearer good-1')
            .send({ ...body, language: 'cobol' })
            .expect(400)
        expect(res.body.error).toMatch(/language/)
    })

    it('rejects versions that are not installed', async () => {
        const { app } = setup()
        const res = await request(app)
            .post('/execute')
            .set('Authorization', 'Bearer good-1')
            .send({ ...body, version: '1.0.0' })
            .expect(400)
        expect(res.body.error).toMatch(/not installed/)
    })

    it('rejects too many files and oversized code', async () => {
        const { app } = setup()
        const auth = { Authorization: 'Bearer good-1' }
        await request(app)
            .post('/execute')
            .set(auth)
            .send({ ...body, files: Array.from({ length: 11 }, () => ({ content: '' })) })
            .expect(400)
        await request(app)
            .post('/execute')
            .set(auth)
            .send({ ...body, files: [{ content: 'x'.repeat(101 * 1024) }] })
            .expect(400)
    })

    it('passes through Piston error messages', async () => {
        const { app } = setup({ execute: async () => ({ ok: false, status: 400, message: 'runtime is unknown' }) })
        const res = await request(app).post('/execute').set('Authorization', 'Bearer good-1').send(body).expect(400)
        expect(res.body.error).toBe('runtime is unknown')
    })

    it('rate limits per user', async () => {
        const { app } = setup({ perMinute: 2 })
        const send = (user: string) => request(app).post('/execute').set('Authorization', `Bearer ${user}`).send(body)
        await send('good-a').expect(200)
        await send('good-a').expect(200)
        const limited = await send('good-a').expect(429)
        expect(limited.headers['retry-after'] ?? limited.headers['ratelimit']).toBeDefined()
        // Another user has their own budget
        await send('good-b').expect(200)
    })

    it('reports a killed process', async () => {
        const execute = vi.fn<PistonClient['execute']>(async () => ({
            ok: true,
            run: stage({ code: null, signal: 'SIGKILL' }),
        }))
        const { app } = setup({ execute })
        const res = await request(app).post('/execute').set('Authorization', 'Bearer good-1').send(body).expect(200)
        expect(res.body).toMatchObject({ exitCode: null, signal: 'SIGKILL' })
    })
})

describe('GET /health', () => {
    it('reports piston status', async () => {
        const { app } = setup()
        await request(app).get('/health').expect(200, { ok: true, piston: 'up' })
    })
})
