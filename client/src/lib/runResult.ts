/** Response of the server's POST /execute. */
export interface RunResult {
    stdout: string
    stderr: string
    output: string
    exitCode: number | null
    signal: string | null
    compile?: { stdout: string; stderr: string; code: number | null }
    durationMs: number
}

/** Server-side run timeout (server/src/execute.ts SANDBOX_LIMITS.run_timeout). */
const RUN_TIMEOUT_MS = 3000

export function formatRunStatus(r: RunResult): { text: string; ok: boolean } {
    if (r.compile && r.compile.code !== 0 && r.compile.code !== null) {
        return { text: `Compile failed with code ${r.compile.code}`, ok: false }
    }
    if (r.signal) {
        const reason =
            r.signal === 'SIGKILL'
                ? r.durationMs >= RUN_TIMEOUT_MS - 100
                    ? ': time limit exceeded'
                    : ': memory or process limit exceeded'
                : ''
        return { text: `Killed (${r.signal})${reason}`, ok: false }
    }
    return { text: `Exited with code ${r.exitCode ?? '?'} · ${r.durationMs} ms`, ok: r.exitCode === 0 }
}

export function hasNoOutput(r: RunResult): boolean {
    return !r.stdout && !r.stderr && !r.compile?.stderr && r.exitCode === 0
}
