import { useRef, useState } from 'react'
import type * as Y from 'yjs'
import { FilePlus, FileArchive, Code, Download, Pencil, Trash2, Play } from 'lucide-react'
import { cn } from '../../lib/cn'
import { deleteFile, renameFile, validateName, addFile, MAX_FILES, type FileEntry } from '../../lib/roomDoc'
import { downloadBlob, fetchGist, gistId, importFiles, readZip, zipProject } from '../../lib/projectFiles'
import { errorMessage } from '../../lib/api'
import type { Peer } from '../../hooks/useRoomDoc'
import { useToast } from '../../context/toastContext'
import { Avatar, PromptModal } from '../Modal'

type Dialog = { kind: 'new' } | { kind: 'rename'; file: FileEntry } | { kind: 'gist' } | null

export default function FileTree({ doc, files, entry, activeId, peers, readOnly, roomName, onOpen }: {
    doc: Y.Doc
    files: FileEntry[]
    entry: string
    activeId: string | null
    peers: Peer[]
    readOnly: boolean
    roomName: string
    onOpen: (id: string) => void
}) {
    const toast = useToast()
    const [dialog, setDialog] = useState<Dialog>(null)
    const zipInput = useRef<HTMLInputElement>(null)

    async function download() {
        downloadBlob(await zipProject(doc), `${roomName || 'project'}.zip`)
    }

    async function importZip(file: File) {
        try {
            const skipped = importFiles(doc, await readZip(await file.arrayBuffer()))
            if (skipped) toast(`${skipped} files were skipped (limit is ${MAX_FILES} files).`)
        } catch (error) {
            toast(`Could not read the zip: ${errorMessage(error)}`)
        }
    }

    async function importGist(input: string) {
        setDialog(null)
        const id = gistId(input)
        if (!id) return
        try {
            const skipped = importFiles(doc, await fetchGist(id))
            if (skipped) toast(`${skipped} files were skipped (limit is ${MAX_FILES} files).`)
            else toast('Gist imported.', 'success')
        } catch (error) {
            toast(`Could not import the gist: ${errorMessage(error)}`)
        }
    }

    function remove(file: FileEntry) {
        if (files.length <= 1) return
        if (window.confirm(`Delete ${file.name} for everyone?`)) deleteFile(doc, file.id)
    }

    const iconButton = 'rounded p-1 text-muted hover:bg-accent hover:text-white disabled:opacity-40'

    return (
        <nav aria-label="Files" className="h-full bg-surface flex flex-col min-h-0 text-sm">
            <div className="h-10 shrink-0 px-2 border-b border-accent flex items-center justify-between">
                <span className="px-1 text-muted uppercase text-xs tracking-wide">Files</span>
                <div className="flex">
                    <button className={iconButton} disabled={readOnly || files.length >= MAX_FILES} onClick={() => setDialog({ kind: 'new' })} aria-label="New file" title="New file">
                        <FilePlus size={16} />
                    </button>
                    <button className={iconButton} disabled={readOnly} onClick={() => zipInput.current?.click()} aria-label="Import zip" title="Import zip">
                        <FileArchive size={16} />
                    </button>
                    <button className={iconButton} disabled={readOnly} onClick={() => setDialog({ kind: 'gist' })} aria-label="Import gist" title="Import GitHub gist">
                        <Code size={16} />
                    </button>
                    <button className={iconButton} onClick={download} aria-label="Download project" title="Download as zip">
                        <Download size={16} />
                    </button>
                </div>
                <input
                    ref={zipInput}
                    type="file"
                    accept=".zip,application/zip"
                    className="hidden"
                    onChange={(e) => {
                        const file = e.target.files?.[0]
                        if (file) importZip(file)
                        e.target.value = ''
                    }}
                />
            </div>
            <ul className="scroll-themed flex-1 overflow-auto py-1">
                {files.map((f) => {
                    const here = peers.filter((p) => p.fileId === f.id)
                    return (
                        <li key={f.id} className={cn('group flex items-center gap-1 pr-1', f.id === activeId && 'bg-accent')}>
                            <button onClick={() => onOpen(f.id)} className="flex-1 min-w-0 text-left px-3 py-1 truncate" title={f.name}>
                                {f.name}
                                {f.id === entry && <span className="ml-1 text-[10px] text-muted">(entry)</span>}
                            </button>
                            <span className="flex -space-x-1">
                                {here.slice(0, 3).map((p) => <Avatar key={p.id} name={p.name} color={p.color} size={14} />)}
                            </span>
                            {!readOnly && (
                                <span className="hidden group-hover:flex group-focus-within:flex">
                                    {f.id !== entry && (
                                        <button className={iconButton} onClick={() => doc.getMap('meta').set('entry', f.id)} aria-label={`Run ${f.name} first`} title="Make entry file">
                                            <Play size={12} />
                                        </button>
                                    )}
                                    <button className={iconButton} onClick={() => setDialog({ kind: 'rename', file: f })} aria-label={`Rename ${f.name}`} title="Rename">
                                        <Pencil size={12} />
                                    </button>
                                    <button className={iconButton} disabled={files.length <= 1} onClick={() => remove(f)} aria-label={`Delete ${f.name}`} title="Delete">
                                        <Trash2 size={12} />
                                    </button>
                                </span>
                            )}
                        </li>
                    )
                })}
            </ul>

            {dialog?.kind === 'new' && (
                <PromptModal
                    title="New file"
                    label="File name"
                    submitLabel="Create"
                    validate={(v) => validateName(doc, v)}
                    onSubmit={(name) => {
                        setDialog(null)
                        onOpen(addFile(doc, name))
                    }}
                    onClose={() => setDialog(null)}
                />
            )}
            {dialog?.kind === 'rename' && (
                <PromptModal
                    title="Rename file"
                    label="File name"
                    initial={dialog.file.name}
                    validate={(v) => validateName(doc, v, dialog.file.id)}
                    onSubmit={(name) => {
                        renameFile(doc, dialog.file.id, name)
                        setDialog(null)
                    }}
                    onClose={() => setDialog(null)}
                />
            )}
            {dialog?.kind === 'gist' && (
                <PromptModal
                    title="Import a GitHub gist"
                    label="Gist URL or ID"
                    submitLabel="Import"
                    validate={(v) => (gistId(v) ? { ok: true, name: v } : { ok: false, error: 'Paste a gist URL or ID.' })}
                    onSubmit={importGist}
                    onClose={() => setDialog(null)}
                />
            )}
        </nav>
    )
}
