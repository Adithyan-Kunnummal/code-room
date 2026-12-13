/** Response of the server's POST /execute and POST /tests. */
export interface RunResult {
    stdout: string
    stderr: string
    output: string
    exitCode: number | null
    signal: string | null
    compile?: { stdout: string; stderr: string; code: number | null }
    durationMs: number
    runId?: string | null
    tests?: TestSummary
}

export interface CaseResult {
    index: number
    ok: boolean
    error?: string
}

export interface TestSummary {
    cases: CaseResult[]
    passed: number
    total: number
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

export function failed(r: RunResult): boolean {
    return !formatRunStatus(r).ok || (!!r.tests && r.tests.passed < r.tests.total)
}

export function parseRunResult(json: string | undefined): RunResult | null {
    if (!json) return null
    try {
        return JSON.parse(json) as RunResult
    } catch {
        return null
    }
}
