import { createServer } from 'node:http'
import { pino } from 'pino'
import { createApp } from './app.ts'
import { createCollab } from './collab.ts'
import { loadEnv } from './env.ts'
import { createPistonClient } from './piston.ts'
import { createSupabase, createSupabaseRoomStore, createSupabaseVerifier } from './supabase.ts'

const env = loadEnv()
const logger = pino({ level: env.LOG_LEVEL })

const supabase = createSupabase(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY)
const verify = createSupabaseVerifier(supabase)
const piston = createPistonClient(env.PISTON_URL)

const app = createApp({ verify, piston, logger, corsOrigins: env.CORS_ORIGINS })
const collab = createCollab({
    verify,
    store: createSupabaseRoomStore(supabase),
    logger,
    allowedOrigins: env.CORS_ORIGINS,
})

const server = createServer(app)
collab.attach(server)

server.listen(env.PORT, () => {
    logger.info({ port: env.PORT }, 'server listening')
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
