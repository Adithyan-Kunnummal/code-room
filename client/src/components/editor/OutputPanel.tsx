import { useEffect } from 'react'
import { cn } from '../../lib/cn'
import { formatRunStatus, hasNoOutput } from '../../lib/runResult'
import { useChatScroll } from '../../hooks/useChatScroll'
import type { RunOutcome } from '../../hooks/useCodeRunner'

interface OutputPanelProps {
    outcome: RunOutcome | null
    isRunning: boolean
    onClear: () => void
}

export default function OutputPanel({ outcome, isRunning, onClear }: OutputPanelProps) {
    const { containerRef, scrollToBottom } = useChatScroll()

    useEffect(() => {
        scrollToBottom()
    }, [outcome, scrollToBottom])

    const status = outcome?.kind === 'result' ? formatRunStatus(outcome.result) : null

    return (
        <div className="h-full bg-surface flex flex-col min-h-0">
            <div className="h-10 shrink-0 border-b border-accent flex items-center justify-between px-4">
                <span>Output</span>
                <button
                    onClick={onClear}
                    disabled={!outcome || isRunning}
                    className="text-sm text-muted hover:text-white disabled:opacity-40"
                >
                    Clear
                </button>
            </div>

            <div ref={containerRef} className="scroll-themed flex-1 overflow-auto p-4 text-sm font-mono whitespace-pre-wrap min-h-0">
                {isRunning && <p className="text-muted">Running…</p>}

                {outcome?.kind === 'error' && <p className="text-danger">{outcome.message}</p>}

                {outcome?.kind === 'result' && (
                    <>
                        {outcome.result.compile?.stderr && <pre className="text-danger">{outcome.result.compile.stderr}</pre>}
                        {outcome.result.stdout && <pre>{outcome.result.stdout}</pre>}
                        {outcome.result.stderr && <pre className="text-danger">{outcome.result.stderr}</pre>}
                        {hasNoOutput(outcome.result) && <p className="text-muted italic">No output</p>}
                        {status && (
                            <p className={cn('mt-3 border-t border-accent pt-2 text-xs', status.ok ? 'text-muted' : 'text-warning')}>
                                {status.text}
                            </p>
                        )}
                    </>
                )}
            </div>
        </div>
    )
}
