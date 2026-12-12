import { randomUUID } from 'node:crypto'
import express, { type Express, type NextFunction, type Request, type Response } from 'express'
import cors from 'cors'
import helmet from 'helmet'
import { pinoHttp } from 'pino-http'
import type { Logger } from 'pino'
import type { VerifyToken } from './auth.ts'
import { createExecuteRouter, type ExecuteOptions } from './execute.ts'
import type { PistonClient } from './piston.ts'

export interface AppOptions {
    verify: VerifyToken
    piston: PistonClient
    logger: Logger
    corsOrigins: string[]
    rateLimits?: Pick<ExecuteOptions, 'perMinute' | 'perDay' | 'concurrency'>
}

export function createApp({ verify, piston, logger, corsOrigins, rateLimits = {} }: AppOptions): Express {
    const app = express()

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

    app.use(createExecuteRouter({ verify, piston, ...rateLimits }))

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
