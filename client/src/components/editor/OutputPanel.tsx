import { useEffect, useState } from 'react'
import { Wand2 } from 'lucide-react'
import { cn } from '../../lib/cn'
import { failed, formatRunStatus, hasNoOutput, parseRunResult, type RunResult } from '../../lib/runResult'
import { isRunning, type RunState } from '../../lib/roomDoc'
import { useChatScroll } from '../../hooks/useChatScroll'

export function RunOutput({ result }: { result: RunResult }) {
    const status = formatRunStatus(result)
    return (
        <>
            {result.tests && (
                <ul className="mb-2 space-y-0.5">
                    {result.tests.cases.map((c) => (
                        <li key={c.index} className={c.ok ? 'text-success' : 'text-danger'}>
                            {c.ok ? '✓' : '✗'} Case {c.index + 1}{c.error ? `: ${c.error}` : ''}
                        </li>
                    ))}
                    <li className="font-semibold">{result.tests.passed}/{result.tests.total} passed</li>
                </ul>
            )}
            {result.compile?.stderr && <pre className="text-danger">{result.compile.stderr}</pre>}
            {result.stdout && <pre>{result.stdout}</pre>}
            {result.stderr && <pre className="text-danger">{result.stderr}</pre>}
            {hasNoOutput(result) && !result.tests && <p className="text-muted italic">No output</p>}
            <p className={cn('mt-3 border-t border-accent pt-2 text-xs', status.ok ? 'text-muted' : 'text-warning')}>{status.text}</p>
        </>
    )
}

/** Shared output: everyone sees who is running and the same result. */
export default function OutputPanel({ run, requestError, stdin, args, onStdin, onArgs, onFix }: {
    run: RunState
    requestError: string | null
    stdin: string
    args: string
    onStdin: (v: string) => void
    onArgs: (v: string) => void
    onFix: (() => void) | null
}) {
    const { containerRef, scrollToBottom } = useChatScroll()
    const [showInput, setShowInput] = useState(false)
    const result = parseRunResult(run.result)
    const running = isRunning(run)

    useEffect(() => {
        scrollToBottom()
    }, [run, scrollToBottom])

    return (
        <div className="h-full flex flex-col min-h-0">
            <div className="shrink-0 border-b border-accent px-4 py-1 text-xs">
                <button onClick={() => setShowInput((s) => !s)} className="text-muted hover:text-white">
                    {showInput ? '▾' : '▸'} Input and arguments
                </button>
                {showInput && (
                    <div className="mt-1 space-y-1 pb-1">
                        <textarea
                            value={stdin}
                            onChange={(e) => onStdin(e.target.value)}
                            placeholder="stdin"
                            aria-label="Standard input"
                            rows={3}
                            className="w-full rounded bg-panel px-2 py-1 font-mono outline-none focus:ring-1 focus:ring-muted"
                        />
                        <input
                            value={args}
                            onChange={(e) => onArgs(e.target.value)}
                            placeholder="arguments, space separated"
                            aria-label="Command-line arguments"
                            className="w-full rounded bg-panel px-2 py-1 font-mono outline-none focus:ring-1 focus:ring-muted"
                        />
                    </div>
                )}
            </div>

            <div ref={containerRef} className="scroll-themed flex-1 overflow-auto p-4 text-sm font-mono whitespace-pre-wrap min-h-0" aria-live="polite">
                {requestError && <p className="text-danger">{requestError}</p>}
                {running && <p className="text-muted">{run.by ?? 'Someone'} is {run.kind === 'tests' ? 'running tests' : 'running'}…</p>}
                {!running && run.error && <p className="text-danger">{run.error}</p>}
                {!running && result && (
                    <>
                        {run.by && <p className="mb-2 text-xs text-muted">{run.kind === 'tests' ? 'Tests' : 'Run'} by {run.by}</p>}
                        <RunOutput result={result} />
                        {onFix && failed(result) && (
                            <button onClick={onFix} className="mt-2 flex items-center gap-1 rounded bg-accent px-2 py-1 font-sans text-xs hover:bg-accent-hover">
                                <Wand2 size={14} /> Fix this error
                            </button>
                        )}
                    </>
                )}
                {!running && !result && !run.error && !requestError && <p className="text-muted">Run the code to see output here.</p>}
            </div>
        </div>
    )
}
