import 'dotenv/config'
import { z } from 'zod'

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
})

export type Env = z.infer<typeof EnvSchema>

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
    const parsed = EnvSchema.safeParse(source)
    if (!parsed.success) {
        throw new Error(`Invalid environment:\n${z.prettifyError(parsed.error)}`)
    }
    return parsed.data
}
