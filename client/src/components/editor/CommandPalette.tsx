import { useEffect, useRef, useState } from 'react'
import { cn } from '../../lib/cn'
import { Modal } from '../Modal'

export interface Command {
    id: string
    label: string
    shortcut?: string
    run: () => void
}

export default function CommandPalette({ commands, onClose }: { commands: Command[]; onClose: () => void }) {
    const [query, setQuery] = useState('')
    const [index, setIndex] = useState(0)
    const inputRef = useRef<HTMLInputElement>(null)
    const q = query.toLowerCase()
    const shown = commands.filter((c) => c.label.toLowerCase().includes(q))
    const selected = Math.min(index, Math.max(0, shown.length - 1))

    useEffect(() => inputRef.current?.focus(), [])

    function choose(c: Command | undefined) {
        if (!c) return
        onClose()
        c.run()
    }

    return (
        <Modal title="Commands" onClose={onClose}>
            <div className="p-3">
                <input
                    ref={inputRef}
                    value={query}
                    onChange={(e) => { setQuery(e.target.value); setIndex(0) }}
                    onKeyDown={(e) => {
                        if (e.key === 'ArrowDown') { e.preventDefault(); setIndex((i) => Math.min(i + 1, shown.length - 1)) }
                        else if (e.key === 'ArrowUp') { e.preventDefault(); setIndex((i) => Math.max(i - 1, 0)) }
                        else if (e.key === 'Enter') { e.preventDefault(); choose(shown[selected]) }
                    }}
                    placeholder="Type a command"
                    aria-label="Command"
                    role="combobox"
                    aria-expanded="true"
                    aria-controls="palette-list"
                    className="w-full rounded bg-panel px-3 py-2 outline-none focus:ring-1 focus:ring-muted"
                />
                <ul id="palette-list" role="listbox" className="mt-2 max-h-80 overflow-auto">
                    {shown.map((c, i) => (
                        <li key={c.id} role="option" aria-selected={i === selected}>
                            <button
                                onClick={() => choose(c)}
                                onMouseEnter={() => setIndex(i)}
                                className={cn('flex w-full justify-between rounded px-3 py-2 text-left text-sm', i === selected && 'bg-accent')}
                            >
                                {c.label}
                                {c.shortcut && <kbd className="text-xs text-muted">{c.shortcut}</kbd>}
                            </button>
                        </li>
                    ))}
                    {shown.length === 0 && <li className="px-3 py-2 text-sm text-muted">No matching command.</li>}
                </ul>
            </div>
        </Modal>
    )
}

const SHORTCUTS: [string, string][] = [
    ['Ctrl/Cmd + Enter', 'Run'],
    ['Ctrl/Cmd + S', 'Save'],
    ['Ctrl/Cmd + K', 'Command palette'],
    ['Shift + Alt + F', 'Format (JavaScript/TypeScript)'],
    ['Ctrl/Cmd + Z / Shift + Z', 'Undo / redo your own edits'],
    ['?', 'This help (outside the editor)'],
]

export function HelpOverlay({ onClose }: { onClose: () => void }) {
    return (
        <Modal title="Keyboard shortcuts" onClose={onClose}>
            <table className="m-4 text-sm">
                <tbody>
                    {SHORTCUTS.map(([keys, what]) => (
                        <tr key={keys}>
                            <td className="pr-6 py-1"><kbd className="rounded bg-panel px-2 py-0.5 text-xs">{keys}</kbd></td>
                            <td className="py-1">{what}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
            <p className="px-4 pb-4 text-xs text-muted">Write L42 in chat to link to line 42.</p>
        </Modal>
    )
}
