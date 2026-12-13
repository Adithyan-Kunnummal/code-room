/** In-process run metrics and a circuit breaker for Piston. */

const WINDOW = 500

interface LangStats {
    count: number
    errors: number
    timeouts: number
    durations: number[]
}

function percentile(sorted: number[], p: number) {
    if (sorted.length === 0) return 0
    return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))]!
}

// shortcut: metrics live in memory and reset on restart; export to Prometheus/Grafana when running more than one instance.
export class Metrics {
    private started = Date.now()
    private byLanguage = new Map<string, LangStats>()
    private rejected = { rateLimited: 0, breakerOpen: 0, invalid: 0 }

    record(language: string, durationMs: number, outcome: 'ok' | 'error' | 'timeout') {
        const s = this.byLanguage.get(language) ?? { count: 0, errors: 0, timeouts: 0, durations: [] }
        s.count += 1
        if (outcome === 'error') s.errors += 1
        if (outcome === 'timeout') s.timeouts += 1
        s.durations.push(durationMs)
        if (s.durations.length > WINDOW) s.durations.shift()
        this.byLanguage.set(language, s)
    }

    reject(kind: keyof Metrics['rejected']) {
        this.rejected[kind] += 1
    }

    snapshot(breaker: CircuitBreaker) {
        const languages: Record<string, unknown> = {}
        let total = 0
        let errors = 0
        for (const [lang, s] of this.byLanguage) {
            const sorted = [...s.durations].sort((a, b) => a - b)
            total += s.count
            errors += s.errors
            languages[lang] = {
                runs: s.count,
                errorRate: s.count ? s.errors / s.count : 0,
                timeouts: s.timeouts,
                p50Ms: percentile(sorted, 50),
                p95Ms: percentile(sorted, 95),
            }
        }
        return {
            uptimeSeconds: Math.round((Date.now() - this.started) / 1000),
            runs: total,
            errorRate: total ? errors / total : 0,
            rejected: this.rejected,
            breaker: breaker.state(),
            languages,
        }
    }
}

/** Opens after `threshold` consecutive failures; lets one request through after `coolDownMs`. */
export class CircuitBreaker {
    private failures = 0
    private openedAt = 0

    constructor(
        private threshold = 5,
        private coolDownMs = 30_000
    ) {}

    canRequest() {
        if (this.failures < this.threshold) return true
        return Date.now() - this.openedAt >= this.coolDownMs
    }

    success() {
        this.failures = 0
    }

    failure() {
        this.failures += 1
        if (this.failures >= this.threshold) this.openedAt = Date.now()
    }

    state() {
        if (this.failures < this.threshold) return 'closed'
        return Date.now() - this.openedAt >= this.coolDownMs ? 'half-open' : 'open'
    }
}

export const MAX_OUTPUT_BYTES = 64 * 1024

export function truncateOutput(s: string): string {
    if (Buffer.byteLength(s) <= MAX_OUTPUT_BYTES) return s
    const cut = Buffer.from(s).subarray(0, MAX_OUTPUT_BYTES).toString('utf8')
    return `${cut}\n… output truncated at 64 KB`
}
