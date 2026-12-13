import { useEffect, useMemo, useState } from 'react'
import type * as Y from 'yjs'
import { Bookmark, History, PlayCircle } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { allFiles } from '../../lib/roomDoc'
import { importFiles, type ImportedFile } from '../../lib/projectFiles'
import { useToast } from '../../context/toastContext'
import { Modal } from '../Modal'
import DiffModal from './DiffModal'

interface Snapshot {
    id: string
    label: string | null
    created_at: string
    files: ImportedFile[]
    author: string
}

/** Versions from room_snapshots: diff against now, restore as a normal edit, and a playback slider. */
export default function HistoryPanel({ roomId, doc, readOnly, onCheckpoint, onVersionSaved }: {
    roomId: string
    doc: Y.Doc
    readOnly: boolean
    onCheckpoint: (label: string) => boolean
    onVersionSaved: (fn: () => void) => () => void
}) {
    const toast = useToast()
    const [snapshots, setSnapshots] = useState<Snapshot[]>([])
    const [refresh, setRefresh] = useState(0)
    const [label, setLabel] = useState('')
    const [diff, setDiff] = useState<{ snap: Snapshot; file: string } | null>(null)
    const [playback, setPlayback] = useState(false)

    useEffect(() => onVersionSaved(() => setRefresh((r) => r + 1)), [onVersionSaved])

    useEffect(() => {
        let cancelled = false
        supabase
            .from('room_snapshots')
            .select('id, label, created_at, files, profiles(display_name)')
            .eq('room_id', roomId)
            .order('created_at', { ascending: false })
            .limit(200)
            .then(({ data }) => {
                if (cancelled || !data) return
                setSnapshots(data.map((s) => ({
                    id: s.id, label: s.label, created_at: s.created_at,
                    files: s.files as unknown as ImportedFile[],
                    author: s.profiles?.display_name ?? 'Auto-save',
                })))
            })
        return () => { cancelled = true }
    }, [roomId, refresh])

    function checkpoint(e: React.FormEvent) {
        e.preventDefault()
        if (!label.trim()) return
        if (onCheckpoint(label.trim().slice(0, 80))) setLabel('')
        else toast('Not connected; try again in a moment.')
    }

    function restore(snap: Snapshot) {
        importFiles(doc, snap.files)
        setDiff(null)
        toast(`Restored the version from ${new Date(snap.created_at).toLocaleString()}. Undo with Ctrl+Z.`, 'success')
    }

    const current = diff ? allFiles(doc).find((f) => f.name === diff.file)?.content ?? '' : ''

    return (
        <div className="h-full flex flex-col min-h-0 text-sm">
            <div className="shrink-0 border-b border-accent p-2 space-y-2">
                {!readOnly && (
                    <form onSubmit={checkpoint} className="flex gap-1">
                        <input
                            value={label}
                            onChange={(e) => setLabel(e.target.value)}
                            placeholder="Checkpoint name, e.g. before refactor"
                            aria-label="Checkpoint name"
                            maxLength={80}
                            className="flex-1 min-w-0 rounded bg-panel px-2 py-1 outline-none focus:ring-1 focus:ring-muted"
                        />
                        <button type="submit" disabled={!label.trim()} className="flex items-center gap-1 rounded bg-accent px-2 hover:bg-accent-hover disabled:opacity-50">
                            <Bookmark size={14} /> Save
                        </button>
                    </form>
                )}
                <button
                    onClick={() => setPlayback(true)}
                    disabled={snapshots.length === 0}
                    className="flex items-center gap-1 rounded px-2 py-1 hover:bg-accent disabled:opacity-50"
                >
                    <PlayCircle size={14} /> Playback
                </button>
            </div>
            <ul className="scroll-themed flex-1 overflow-auto">
                {snapshots.length === 0 && <li className="p-4 text-muted">No versions yet. They are saved every few minutes and at checkpoints.</li>}
                {snapshots.map((s) => (
                    <li key={s.id} className="border-b border-accent/50 px-3 py-2">
                        <div className="flex items-center gap-1">
                            <History size={14} className="text-muted shrink-0" />
                            <span className="font-medium truncate">{s.label ?? 'Auto-save'}</span>
                        </div>
                        <p className="text-xs text-muted">{new Date(s.created_at).toLocaleString()} · {s.author}</p>
                        <div className="mt-1 flex flex-wrap gap-1">
                            {s.files.map((f) => (
                                <button key={f.name} onClick={() => setDiff({ snap: s, file: f.name })} className="rounded bg-panel px-2 py-0.5 text-xs hover:bg-accent">
                                    {f.name}
                                </button>
                            ))}
                        </div>
                    </li>
                ))}
            </ul>

            {diff && (
                <DiffModal
                    title={`${diff.file} · ${diff.snap.label ?? new Date(diff.snap.created_at).toLocaleString()}`}
                    fileName={diff.file}
                    current={current}
                    proposed={diff.snap.files.find((f) => f.name === diff.file)?.content ?? ''}
                    rightLabel="This version"
                    {...(!readOnly ? { applyLabel: 'Restore this version', onApply: () => restore(diff.snap) } : {})}
                    onClose={() => setDiff(null)}
                />
            )}
            {playback && <Playback snapshots={snapshots} onClose={() => setPlayback(false)} />}
        </div>
    )
}

/**
 * Scrub through saved versions in time order.
 * shortcut: steps between snapshots, without per-character author colors (Yjs PermanentUserData); add it for fine-grained replay.
 */
function Playback({ snapshots, onClose }: { snapshots: Snapshot[]; onClose: () => void }) {
    const ordered = useMemo(() => [...snapshots].reverse(), [snapshots])
    const [index, setIndex] = useState(ordered.length - 1)
    const snap = ordered[index]!
    const names = snap.files.map((f) => f.name)
    const [file, setFile] = useState(names[0] ?? '')
    const shown = snap.files.find((f) => f.name === file) ?? snap.files[0]

    return (
        <Modal title="Session playback" onClose={onClose} wide>
            <div className="p-4 space-y-3 text-sm">
                <input
                    type="range"
                    min={0}
                    max={ordered.length - 1}
                    value={index}
                    onChange={(e) => setIndex(Number(e.target.value))}
                    aria-label="Version"
                    className="w-full accent-success"
                />
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
                    <span>{index + 1} / {ordered.length} · {new Date(snap.created_at).toLocaleString()} · {snap.label ?? 'Auto-save'} · {snap.author}</span>
                    <select value={shown?.name ?? ''} onChange={(e) => setFile(e.target.value)} aria-label="File" className="rounded bg-panel px-2 py-1 text-white">
                        {names.map((n) => <option key={n}>{n}</option>)}
                    </select>
                </div>
                <pre className="scroll-themed h-[55vh] overflow-auto rounded bg-black/50 p-3 font-mono text-xs">{shown?.content ?? ''}</pre>
            </div>
        </Modal>
    )
}
