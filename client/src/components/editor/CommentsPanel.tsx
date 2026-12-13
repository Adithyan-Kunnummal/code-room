import { useState } from 'react'
import * as Y from 'yjs'
import { Check, MessageSquarePlus } from 'lucide-react'
import { COMMENTS_KEY, fileText, type FileEntry, type LineComment } from '../../lib/roomDoc'

function lineOf(doc: Y.Doc, c: LineComment): number | null {
    const pos = Y.createAbsolutePositionFromRelativePosition(Y.createRelativePositionFromJSON(c.anchor), doc)
    const text = fileText(doc, c.fileId)
    if (!pos || !text) return null
    return text.toString().slice(0, pos.index).split('\n').length
}

function update(doc: Y.Doc, id: string, change: (c: LineComment) => LineComment) {
    const list = doc.getArray<LineComment>(COMMENTS_KEY)
    const i = list.toArray().findIndex((c) => c.id === id)
    if (i < 0) return
    doc.transact(() => {
        const next = change(list.get(i))
        list.delete(i, 1)
        list.insert(i, [next])
    })
}

/** Comment threads anchored with Yjs relative positions, so they follow edits. */
export default function CommentsPanel({ doc, comments, files, activeId, cursor, user, readOnly, onJump }: {
    doc: Y.Doc
    comments: LineComment[]
    files: FileEntry[]
    activeId: string | null
    /** Where a new comment goes: the start of the selected line. */
    cursor: () => { from: number }
    user: { id: string; name: string }
    readOnly: boolean
    onJump: (fileId: string, line: number) => void
}) {
    const [draft, setDraft] = useState('')
    const [replies, setReplies] = useState<Record<string, string>>({})
    const [showResolved, setShowResolved] = useState(false)
    const names = new Map(files.map((f) => [f.id, f.name]))

    function add(e: React.FormEvent) {
        e.preventDefault()
        const text = activeId ? fileText(doc, activeId) : null
        if (!text || !draft.trim()) return
        const { from } = cursor()
        const comment: LineComment = {
            id: crypto.randomUUID(),
            fileId: activeId!,
            anchor: Y.relativePositionToJSON(Y.createRelativePositionFromTypeIndex(text, from)),
            authorId: user.id,
            authorName: user.name,
            text: draft.trim().slice(0, 2000),
            createdAt: Date.now(),
            resolved: false,
            replies: [],
        }
        doc.getArray<LineComment>(COMMENTS_KEY).push([comment])
        setDraft('')
    }

    function reply(id: string) {
        const text = replies[id]?.trim()
        if (!text) return
        update(doc, id, (c) => ({ ...c, replies: [...c.replies, { authorId: user.id, authorName: user.name, text: text.slice(0, 2000), createdAt: Date.now() }] }))
        setReplies((r) => ({ ...r, [id]: '' }))
    }

    const shown = comments.filter((c) => names.has(c.fileId) && (showResolved || !c.resolved))

    return (
        <div className="h-full flex flex-col min-h-0 text-sm">
            {!readOnly && (
                <form onSubmit={add} className="shrink-0 border-b border-accent p-2 flex gap-1">
                    <input
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        placeholder="Comment on the cursor line"
                        aria-label="New comment"
                        className="flex-1 min-w-0 rounded bg-panel px-2 py-1 outline-none focus:ring-1 focus:ring-muted"
                    />
                    <button type="submit" disabled={!draft.trim()} aria-label="Add comment" className="rounded bg-accent px-2 hover:bg-accent-hover disabled:opacity-50">
                        <MessageSquarePlus size={14} />
                    </button>
                </form>
            )}
            <label className="shrink-0 flex items-center gap-1 px-3 py-1 text-xs text-muted">
                <input type="checkbox" checked={showResolved} onChange={(e) => setShowResolved(e.target.checked)} /> Show resolved
            </label>
            <ul className="scroll-themed flex-1 overflow-auto">
                {shown.length === 0 && <li className="p-4 text-muted">No comments. Put the cursor on a line and add one.</li>}
                {shown.map((c) => {
                    const line = lineOf(doc, c)
                    return (
                        <li key={c.id} className={`border-b border-accent/50 px-3 py-2 ${c.resolved ? 'opacity-60' : ''}`}>
                            <div className="flex items-center justify-between gap-2">
                                <button onClick={() => line && onJump(c.fileId, line)} className="text-xs text-warning underline">
                                    {names.get(c.fileId)}{line ? `:L${line}` : ' (line deleted)'}
                                </button>
                                {!readOnly && (
                                    <button
                                        onClick={() => update(doc, c.id, (x) => ({ ...x, resolved: !x.resolved }))}
                                        className="flex items-center gap-1 text-xs text-muted hover:text-white"
                                    >
                                        <Check size={12} /> {c.resolved ? 'Reopen' : 'Resolve'}
                                    </button>
                                )}
                            </div>
                            <p><span className="font-medium">{c.authorName}:</span> {c.text}</p>
                            {c.replies.map((r, i) => (
                                <p key={i} className="ml-3 text-muted"><span className="font-medium text-white">{r.authorName}:</span> {r.text}</p>
                            ))}
                            {!readOnly && !c.resolved && (
                                <form onSubmit={(e) => { e.preventDefault(); reply(c.id) }} className="ml-3 mt-1">
                                    <input
                                        value={replies[c.id] ?? ''}
                                        onChange={(e) => setReplies((r) => ({ ...r, [c.id]: e.target.value }))}
                                        placeholder="Reply"
                                        aria-label={`Reply to ${c.authorName}`}
                                        className="w-full rounded bg-panel px-2 py-0.5 text-xs outline-none focus:ring-1 focus:ring-muted"
                                    />
                                </form>
                            )}
                        </li>
                    )
                })}
            </ul>
        </div>
    )
}
