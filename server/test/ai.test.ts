import { describe, expect, it } from 'vitest'
import request from 'supertest'
import { pino } from 'pino'
import type Anthropic from '@anthropic-ai/sdk'
import type { Document } from '@hocuspocus/server'
import { createApp } from '../src/app.ts'
import { ROOM, roomDoc, seedStore } from './helpers.ts'

/** Minimal stand-in for client.beta.messages.stream(). */
function fakeClient(chunks: string[], usage = { input_tokens: 100, output_tokens: 50 }, stop = 'end_turn') {
    const requests: unknown[] = []
    const client = {
        beta: {
            messages: {
                stream(params: unknown) {
                    requests.push(params)
                    let onText: (t: string) => void = () => {}
                    return {
                        aborted: false,
                        on(event: string, cb: (t: string) => void) {
                            if (event === 'text') onText = cb
                            return this
                        },
                        abort() {
                            this.aborted = true
                        },
                        async finalMessage() {
                            for (const c of chunks) onText(c)
                            return { usage, stop_reason: stop }
                        },
                    }
                },
            },
        },
    }
    return { client: client as unknown as Anthropic, requests }
}

function setup(chunks = ['Hello', ' world'], dailyTokens?: number) {
    const store = seedStore('', { e: 'editor', v: 'viewer' })
    const fake = fakeClient(chunks)
    const doc = roomDoc({ 'main.js': 'console.log(1)' })
    const app = createApp({
        verify: async (t) => ({ id: t, name: `User ${t}` }),
        piston: { runtimes: async () => [], execute: async () => ({ ok: false, status: 500, message: '' }), health: async () => true },
        store,
        getDocument: (id) => (id === ROOM ? (doc as Document) : undefined),
        logger: pino({ level: 'silent' }),
        corsOrigins: [],
        ai: { client: fake.client, ...(dailyTokens ? { dailyTokens } : {}) },
    })
    return { app, store, requests: fake.requests }
}

const body = (over = {}) => ({ roomId: ROOM, messageId: '22222222-2222-4222-8222-222222222222', action: 'explain', ...over })

describe('POST /ai', () => {
    it('streams the answer and posts it to the room chat', async () => {
        const { app, store, requests } = setup()
        const res = await request(app).post('/ai').set('Authorization', 'Bearer e').send(body()).expect(200)
        expect(res.text).toBe('Hello world')
        expect(store.assistant[0]).toMatchObject({ id: body().messageId, userId: 'e' })
        expect(store.assistant[0]!.content).toContain('Hello world')
        const params = requests[0] as { model: string; fallbacks: string; messages: { content: string }[] }
        expect(params.model).toBe('claude-opus-5-5')
        expect(params.fallbacks).toBe('default')
        expect(params.messages[0]!.content).toContain('<file name="main.js" current="true">')
    })

    it('rejects viewers', async () => {
        const { app } = setup()
        await request(app).post('/ai').set('Authorization', 'Bearer v').send(body()).expect(403)
    })

    it('enforces the daily token budget', async () => {
        const { app } = setup(['x'], 120)
        await request(app).post('/ai').set('Authorization', 'Bearer e').send(body()).expect(200)
        await request(app).post('/ai').set('Authorization', 'Bearer e').send(body()).expect(429)
    })

    it('validates the action', async () => {
        const { app } = setup()
        await request(app).post('/ai').set('Authorization', 'Bearer e').send(body({ action: 'hack' })).expect(400)
    })
})
