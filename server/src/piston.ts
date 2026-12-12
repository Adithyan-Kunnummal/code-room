import axios, { type AxiosInstance } from 'axios'

export interface PistonRuntime {
    language: string
    version: string
    aliases: string[]
}

export interface PistonStage {
    stdout: string
    stderr: string
    output: string
    code: number | null
    signal: string | null
}

export interface PistonRequest {
    language: string
    version: string
    files: { name?: string | undefined; content: string }[]
    stdin: string
    args: string[]
    run_timeout: number
    compile_timeout: number
    run_memory_limit: number
    compile_memory_limit: number
}

export type PistonResponse =
    | { ok: true; run: PistonStage; compile?: PistonStage | undefined }
    | { ok: false; status: number; message: string }

export interface PistonClient {
    runtimes(): Promise<PistonRuntime[]>
    execute(body: PistonRequest): Promise<PistonResponse>
    health(): Promise<boolean>
}

const RUNTIME_CACHE_MS = 10 * 60 * 1000

export function createPistonClient(baseURL: string, timeoutMs = 10_000): PistonClient {
    const http: AxiosInstance = axios.create({
        baseURL: baseURL.replace(/\/+$/, '') + '/api/v2',
        timeout: timeoutMs,
        // Piston reports user errors (unknown language, bad version) as 4xx with { message }
        validateStatus: () => true,
    })

    let cache: { at: number; runtimes: PistonRuntime[] } | null = null

    return {
        async runtimes() {
            if (cache && Date.now() - cache.at < RUNTIME_CACHE_MS) return cache.runtimes
            const res = await http.get<PistonRuntime[]>('/runtimes')
            if (res.status !== 200) throw new Error(`Piston /runtimes returned ${res.status}`)
            cache = { at: Date.now(), runtimes: res.data }
            return res.data
        },

        async execute(body) {
            const res = await http.post('/execute', body)
            if (res.status === 200) {
                return { ok: true, run: res.data.run, compile: res.data.compile }
            }
            return {
                ok: false,
                status: res.status,
                message: res.data?.message ?? `Piston returned ${res.status}`,
            }
        },

        async health() {
            try {
                const res = await http.get('/runtimes', { timeout: 3000 })
                return res.status === 200
            } catch {
                return false
            }
        },
    }
}
