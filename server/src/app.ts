import { randomUUID, timingSafeEqual } from 'node:crypto'
import express, { type Express, type NextFunction, type Request, type Response } from 'express'
import cors from 'cors'
import helmet from 'helmet'
import { pinoHttp } from 'pino-http'
import type { Logger } from 'pino'
import type Anthropic from '@anthropic-ai/sdk'
import type { Document } from '@hocuspocus/server'
import type { VerifyToken } from './auth.ts'
import { createExecuteRouter, type ExecuteOptions } from './execute.ts'
import { createAiRouter } from './ai.ts'
import { createHuddleRouter, type HuddleConfig } from './huddle.ts'
import type { PistonClient } from './piston.ts'
import type { RoomStore } from './roomStore.ts'
import { CircuitBreaker, Metrics } from './observability.ts'
import { publicTemplate, TEMPLATES } from './templates.ts'

export interface AppOptions {
    verify: VerifyToken
    piston: PistonClient
    store: RoomStore
    getDocument: (roomId: string) => Document | undefined
    logger: Logger
    corsOrigins: string[]
    ai?: { client: Anthropic; dailyTokens?: number } | null
    livekit?: HuddleConfig | null
    adminToken?: string | undefined
    rateLimits?: Pick<ExecuteOptions, 'perMinute' | 'perDay' | 'concurrency'>
}

function safeEqual(a: string, b: string) {
    const ab = Buffer.from(a)
    const bb = Buffer.from(b)
    return ab.length === bb.length && timingSafeEqual(ab, bb)
}

export function createApp({
    verify, piston, store, getDocument, logger, corsOrigins, ai = null, livekit = null, adminToken, rateLimits = {},
}: AppOptions): Express {
    const app = express()
    const metrics = new Metrics()
    const breaker = new CircuitBreaker()

    app.set('trust proxy', 1)
    app.use(helmet())
    app.use(cors({ origin: corsOrigins }))
    app.use(express.json({ limit: '200kb' }))
    app.use(
        pinoHttp({
            logger,
            genReqId: (req) => (req.headers['x-request-id'] as string | undefined) ?? randomUUID(),
            // Never log request bodies: they contain user code.
            serializers: {
                req: (req) => ({ id: req.id, method: req.method, url: req.url }),
                res: (res) => ({ statusCode: res.statusCode }),
            },
        })
    )

    app.get('/health', async (_req: Request, res: Response) => {
        const pistonUp = await piston.health()
        res.status(pistonUp ? 200 : 503).json({ ok: pistonUp, piston: pistonUp ? 'up' : 'down' })
    })

    // Feature flags for the client.
    app.get('/config', (_req, res) => {
        res.json({ ai: !!ai, huddle: !!livekit })
    })

    app.get('/templates', (_req, res) => {
        res.json(TEMPLATES.map(publicTemplate))
    })

    app.get('/admin/metrics', (req, res) => {
        const token = (req.headers.authorization ?? '').replace(/^Bearer\s+/, '')
        if (!adminToken) {
            res.status(404).json({ error: 'Not found.' })
            return
        }
        if (!safeEqual(token, adminToken)) {
            res.status(401).json({ error: 'Invalid admin token.' })
            return
        }
        res.json(metrics.snapshot(breaker))
    })

    app.use(createExecuteRouter({ verify, piston, store, getDocument, metrics, breaker, ...rateLimits }))
    app.use(createAiRouter({ verify, store, getDocument, client: ai?.client ?? null, ...(ai?.dailyTokens ? { dailyTokens: ai.dailyTokens } : {}) }))
    app.use(createHuddleRouter({ verify, store, livekit }))

    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    app.use((error: Error & { status?: number; type?: string }, req: Request, res: Response, _next: NextFunction) => {
        if (error.type === 'entity.too.large') {
            res.status(413).json({ error: 'Request too large.' })
            return
        }
        if (error.type === 'entity.parse.failed') {
            res.status(400).json({ error: 'Invalid JSON.' })
            return
        }
        req.log.error({ err: error }, 'unhandled error')
        res.status(500).json({ error: 'Internal server error.' })
    })

    return app
}
