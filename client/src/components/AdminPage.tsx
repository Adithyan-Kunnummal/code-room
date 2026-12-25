import { useState } from 'react'
import { Link } from 'react-router-dom'
import { API_URL } from '../lib/api'

interface LangStats { runs: number; errorRate: number; timeouts: number; p50Ms: number; p95Ms: number }
interface MetricsSnapshot {
    uptimeSeconds: number
    runs: number
    errorRate: number
    rejected: Record<string, number>
    breaker: unknown
    languages: Record<string, LangStats>
}

const pct = (n: number) => `${(n * 100).toFixed(1)}%`

/** /admin — sandbox metrics from GET /admin/metrics, behind the server's ADMIN_TOKEN. */
export default function AdminPage() {
    const [token, setToken] = useState(() => {
        try { return sessionStorage.getItem('coderoom:admin') ?? '' } catch { return '' }
    })
    const [metrics, setMetrics] = useState<MetricsSnapshot | null>(null)
    const [error, setError] = useState<string | null>(null)

    async function load(e?: React.FormEvent) {
        e?.preventDefault()
        setError(null)
        try {
            const response = await fetch(`${API_URL}/admin/metrics`, { headers: { Authorization: `Bearer ${token}` } })
            if (!response.ok) throw new Error(response.status === 404 ? 'Metrics are disabled (no ADMIN_TOKEN on the server).' : 'Invalid admin token.')
            setMetrics(await response.json())
            try { sessionStorage.setItem('coderoom:admin', token) } catch { /* private mode */ }
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not load metrics.')
        }
    }

    return (
        <div className="min-h-screen bg-panel text-white px-4 py-10">
            <div className="mx-auto max-w-3xl space-y-6">
                <div className="flex items-center justify-between">
                    <h1 className="text-2xl font-bold">Sandbox metrics</h1>
                    <Link to="/" className="text-sm text-muted hover:text-white">Home</Link>
                </div>
                <form onSubmit={load} className="flex gap-2">
                    <input
                        type="password"
                        value={token}
                        onChange={(e) => setToken(e.target.value)}
                        placeholder="Admin token"
                        aria-label="Admin token"
                        className="flex-1 rounded-lg bg-surface border border-accent px-3 py-2 outline-none focus:border-muted"
                    />
                    <button type="submit" disabled={!token} className="rounded-lg bg-accent px-4 hover:bg-accent-hover disabled:opacity-50">Load</button>
                    {metrics && <button type="button" onClick={() => load()} className="rounded-lg px-3 hover:bg-accent">Refresh</button>}
                </form>
                {error && <p role="alert" className="text-danger">{error}</p>}
                {metrics && (
                    <>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
                            {[
                                ['Runs', String(metrics.runs)],
                                ['Error rate', pct(metrics.errorRate)],
                                ['Uptime', `${Math.round(metrics.uptimeSeconds / 60)} min`],
                                ['Circuit breaker', JSON.stringify(metrics.breaker)],
                            ].map(([label, value]) => (
                                <div key={label} className="rounded-xl bg-surface border border-accent p-3">
                                    <p className="text-xs text-muted">{label}</p>
                                    <p className="font-semibold break-all">{value}</p>
                                </div>
                            ))}
                        </div>
                        <p className="text-sm text-muted">
                            Rejected: {Object.entries(metrics.rejected).map(([k, v]) => `${k} ${v}`).join(' · ')}
                        </p>
                        <table className="w-full text-sm">
                            <thead className="text-left text-muted">
                                <tr><th className="py-1">Language</th><th>Runs</th><th>Error rate</th><th>Timeouts</th><th>p50</th><th>p95</th></tr>
                            </thead>
                            <tbody>
                                {Object.entries(metrics.languages).map(([lang, s]) => (
                                    <tr key={lang} className="border-t border-accent">
                                        <td className="py-1">{lang}</td><td>{s.runs}</td><td>{pct(s.errorRate)}</td><td>{s.timeouts}</td><td>{s.p50Ms} ms</td><td>{s.p95Ms} ms</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                        {Object.keys(metrics.languages).length === 0 && <p className="text-sm text-muted">No runs since the server started.</p>}
                    </>
                )}
            </div>
        </div>
    )
}
