import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import type { RunRow } from '../../lib/database.types'
import type { RunResult, TestSummary } from '../../lib/runResult'
import { Modal } from '../Modal'
import { RunOutput } from './OutputPanel'

type Entry = RunRow & { profiles: { display_name: string } | null }

function toResult(r: RunRow): RunResult {
    return {
        stdout: r.stdout, stderr: r.stderr, output: '', exitCode: r.exit_code, signal: r.signal,
        durationMs: r.duration_ms, ...(r.summary ? { tests: r.summary as unknown as TestSummary } : {}),
    }
}

/** Past runs from the runs table; `refresh` changes after each finished run. */
export default function RunHistory({ roomId, refresh }: { roomId: string; refresh: unknown }) {
    const [runs, setRuns] = useState<Entry[]>([])
    const [open, setOpen] = useState<Entry | null>(null)

    useEffect(() => {
        let cancelled = false
        supabase
            .from('runs')
            .select('*, profiles(display_name)')
            .eq('room_id', roomId)
            .order('created_at', { ascending: false })
            .limit(50)
            .then(({ data }) => {
                if (!cancelled && data) setRuns(data as Entry[])
            })
        return () => { cancelled = true }
    }, [roomId, refresh])

    return (
        <div className="scroll-themed h-full overflow-auto text-sm">
            {runs.length === 0 && <p className="p-4 text-muted">No runs yet.</p>}
            <ul>
                {runs.map((r) => (
                    <li key={r.id}>
                        <button onClick={() => setOpen(r)} className="w-full px-4 py-2 text-left hover:bg-accent border-b border-accent/50">
                            <span className={r.exit_code === 0 && !r.signal ? 'text-success' : 'text-danger'}>●</span>{' '}
                            {r.kind === 'tests' ? 'Tests' : 'Run'} · {r.language} · {r.profiles?.display_name ?? 'Someone'}
                            <span className="block text-xs text-muted">
                                {new Date(r.created_at).toLocaleString()} · {r.duration_ms} ms
                            </span>
                        </button>
                    </li>
                ))}
            </ul>
            {open && (
                <Modal title={`${open.kind === 'tests' ? 'Tests' : 'Run'} · ${new Date(open.created_at).toLocaleString()}`} onClose={() => setOpen(null)} wide>
                    <div className="grid gap-4 p-4 md:grid-cols-2 text-sm">
                        <div>
                            <h3 className="mb-1 text-muted">Code</h3>
                            {(open.files as { name: string; content: string }[]).map((f) => (
                                <div key={f.name} className="mb-2">
                                    <p className="text-xs text-muted">{f.name}</p>
                                    <pre className="scroll-themed max-h-80 overflow-auto rounded bg-black/40 p-2 font-mono text-xs">{f.content}</pre>
                                </div>
                            ))}
                            {open.stdin && <><p className="text-xs text-muted">stdin</p><pre className="rounded bg-black/40 p-2 font-mono text-xs">{open.stdin}</pre></>}
                        </div>
                        <div className="font-mono whitespace-pre-wrap">
                            <h3 className="mb-1 font-sans text-muted">Output</h3>
                            <RunOutput result={toResult(open)} />
                        </div>
                    </div>
                </Modal>
            )}
        </div>
    )
}
