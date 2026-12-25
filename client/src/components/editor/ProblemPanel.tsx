import { FlaskConical } from 'lucide-react'
import type { TemplateInfo } from '../../hooks/useServerConfig'

export default function ProblemPanel({ template, canRun, running, onRunTests }: {
    template: TemplateInfo | undefined
    canRun: boolean
    running: boolean
    onRunTests: () => void
}) {
    if (!template) return <p className="p-4 text-sm text-muted">Loading problem…</p>
    return (
        <div className="scroll-themed h-full overflow-auto p-4 text-sm space-y-3">
            <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-semibold">{template.title}</h3>
                <span className="rounded bg-accent px-2 py-0.5 text-xs capitalize">{template.difficulty}</span>
            </div>
            <p className="whitespace-pre-wrap text-muted">{template.description}</p>
            <p className="text-xs text-muted">
                {template.testCount} hidden tests · {template.languages.join(', ')}
            </p>
            <button
                onClick={onRunTests}
                disabled={!canRun || running}
                className="flex items-center gap-1 rounded bg-accent px-3 py-2 hover:bg-accent-hover disabled:opacity-50"
            >
                <FlaskConical size={16} /> {running ? 'Running…' : 'Run tests'}
            </button>
            <p className="text-xs text-muted">Results appear in the Output tab for everyone.</p>
        </div>
    )
}
