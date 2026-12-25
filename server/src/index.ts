import { createServer } from 'node:http'
import { pino } from 'pino'
import Anthropic from '@anthropic-ai/sdk'
import { createApp } from './app.ts'
import { createCollab } from './collab.ts'
import { loadEnv } from './env.ts'
import { createPistonClient } from './piston.ts'
import { createSupabase, createSupabaseRoomStore, createSupabaseVerifier } from './supabase.ts'

const env = loadEnv()
const logger = pino({ level: env.LOG_LEVEL })

const supabase = createSupabase(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY)
const verify = createSupabaseVerifier(supabase)
const store = createSupabaseRoomStore(supabase)
const piston = createPistonClient(env.PISTON_URL)

const collab = createCollab({ verify, store, logger, allowedOrigins: env.CORS_ORIGINS })

const livekit =
    env.LIVEKIT_URL && env.LIVEKIT_API_KEY && env.LIVEKIT_API_SECRET
        ? { url: env.LIVEKIT_URL, apiKey: env.LIVEKIT_API_KEY, apiSecret: env.LIVEKIT_API_SECRET }
        : null

const app = createApp({
    verify,
    piston,
    store,
    getDocument: collab.getDocument,
    logger,
    corsOrigins: env.CORS_ORIGINS,
    ai: env.AI_ENABLED ? { client: new Anthropic(), dailyTokens: env.AI_DAILY_TOKENS } : null,
    livekit,
    adminToken: env.ADMIN_TOKEN,
})

const server = createServer(app)
collab.attach(server)

server.listen(env.PORT, () => {
    logger.info({ port: env.PORT, ai: env.AI_ENABLED, huddle: !!livekit }, 'server listening')
})

let shuttingDown = false
async function shutdown(signal: string) {
    if (shuttingDown) return
    shuttingDown = true
    logger.info({ signal }, 'shutting down')
    // Persist open rooms before exiting.
    await collab.shutdown()
    server.close(() => process.exit(0))
    setTimeout(() => process.exit(1), 10_000).unref()
}

process.on('SIGTERM', () => void shutdown('SIGTERM'))
process.on('SIGINT', () => void shutdown('SIGINT'))
