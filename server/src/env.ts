import 'dotenv/config'
import { z } from 'zod'

const bool = z
    .enum(['true', 'false', '1', '0', ''])
    .default('false')
    .transform((v) => v === 'true' || v === '1')

const EnvSchema = z.object({
    PORT: z.coerce.number().int().positive().default(3000),
    PISTON_URL: z.url().default('http://localhost:2000'),
    // Comma-separated list of allowed browser origins
    CORS_ORIGINS: z
        .string()
        .default('http://localhost:5173')
        .transform((s) => s.split(',').map((o) => o.trim()).filter(Boolean)),
    SUPABASE_URL: z.url(),
    SUPABASE_SECRET_KEY: z.string().min(1),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),

    // AI pair programmer. Credentials come from ANTHROPIC_API_KEY (or an `ant auth login` profile).
    AI_ENABLED: bool,
    AI_DAILY_TOKENS: z.coerce.number().int().positive().default(200_000),

    // Voice huddles (LiveKit). All three must be set to enable.
    LIVEKIT_URL: z.string().optional(),
    LIVEKIT_API_KEY: z.string().optional(),
    LIVEKIT_API_SECRET: z.string().optional(),

    // Bearer token for GET /admin/metrics. Unset disables the endpoint.
    ADMIN_TOKEN: z.preprocess((v) => (v === '' ? undefined : v), z.string().min(16).optional()),
})

export type Env = z.infer<typeof EnvSchema>

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
    const parsed = EnvSchema.safeParse(source)
    if (!parsed.success) {
        throw new Error(`Invalid environment:\n${z.prettifyError(parsed.error)}`)
    }
    return parsed.data
}
