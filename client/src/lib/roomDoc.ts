import * as Y from 'yjs'
import { extensionOf, languageInfo } from './languages'

/**
 * Shared types inside each room's Y.Doc. Must match server/src/roomDoc.ts.
 *
 * files:    Y.Map<fileId, Y.Map{ name: string, text: Y.Text }>
 * meta:     Y.Map{ language, entry (fileId), template }
 * run:      Y.Map{ status, kind, by, startedAt, finishedAt, runId, result (JSON), error } (written by the server)
 * comments: Y.Array<LineComment>
 */
export const FILES_KEY = 'files'
export const META_KEY = 'meta'
export const RUN_KEY = 'run'
export const COMMENTS_KEY = 'comments'

export interface FileEntry {
    id: string
    name: string
}

export interface LineComment {
    id: string
    fileId: string
    /** Y.RelativePosition JSON, so the anchor follows edits. */
    anchor: unknown
    authorId: string
    authorName: string
    text: string
    createdAt: number
    resolved: boolean
    replies: { authorId: string; authorName: string; text: string; createdAt: number }[]
}

export const MAX_FILES = 20
const FORBIDDEN = /[/\\:*?"<>|]/

export function filesMap(doc: Y.Doc) {
    return doc.getMap<Y.Map<unknown>>(FILES_KEY)
}

export function listFiles(doc: Y.Doc): FileEntry[] {
    const out: FileEntry[] = []
    filesMap(doc).forEach((file, id) => out.push({ id, name: String(file.get('name') ?? id) }))
    return out.sort((a, b) => a.name.localeCompare(b.name))
}

export function fileText(doc: Y.Doc, id: string): Y.Text | null {
    const text = filesMap(doc).get(id)?.get('text')
    return text instanceof Y.Text ? text : null
}

export function newFileId(): string {
    return crypto.randomUUID().slice(0, 8)
}

export type NameCheck = { ok: true; name: string } | { ok: false; error: string }

export function validateName(doc: Y.Doc, input: string, exceptId?: string): NameCheck {
    const name = input.trim()
    if (!name) return { ok: false, error: 'Name is required.' }
    if (name.length > 64) return { ok: false, error: 'Use at most 64 characters.' }
    if (FORBIDDEN.test(name)) return { ok: false, error: 'These characters are not allowed: / \\ : * ? " < > |' }
    if (listFiles(doc).some((f) => f.id !== exceptId && f.name.toLowerCase() === name.toLowerCase())) {
        return { ok: false, error: 'A file with that name already exists.' }
    }
    return { ok: true, name }
}

export function addFile(doc: Y.Doc, name: string, content = ''): string {
    const id = newFileId()
    doc.transact(() => {
        const file = new Y.Map<unknown>()
        const text = new Y.Text()
        text.insert(0, content)
        file.set('name', name)
        file.set('text', text)
        filesMap(doc).set(id, file)
        const meta = doc.getMap(META_KEY)
        if (!meta.get('entry') || !filesMap(doc).has(String(meta.get('entry')))) meta.set('entry', id)
    })
    return id
}

export function renameFile(doc: Y.Doc, id: string, name: string) {
    filesMap(doc).get(id)?.set('name', name)
}

export function deleteFile(doc: Y.Doc, id: string) {
    doc.transact(() => {
        filesMap(doc).delete(id)
        const meta = doc.getMap(META_KEY)
        if (meta.get('entry') === id) meta.set('entry', listFiles(doc)[0]?.id ?? '')
    })
}

export function replaceText(doc: Y.Doc, text: Y.Text, content: string) {
    if (text.toString() === content) return
    doc.transact(() => {
        text.delete(0, text.length)
        text.insert(0, content)
    })
}

export function allFiles(doc: Y.Doc): { id: string; name: string; content: string }[] {
    return listFiles(doc).map((f) => ({ ...f, content: fileText(doc, f.id)?.toString() ?? '' }))
}

/**
 * Switch the room's language. The entry file gets the new extension, and if it
 * still holds the old starter (or nothing) it gets the new language's starter.
 */
export function switchLanguage(doc: Y.Doc, nextId: string) {
    const meta = doc.getMap(META_KEY)
    const prev = languageInfo(String(meta.get('language') ?? 'javascript'))
    const next = languageInfo(nextId)
    if (prev.id === next.id) return
    doc.transact(() => {
        meta.set('language', next.id)
        const entryId = String(meta.get('entry') ?? '')
        const entry = filesMap(doc).get(entryId)
        const text = fileText(doc, entryId)
        if (!entry || !text) return
        const current = text.toString()
        if (!current.trim() || current === prev.starter) {
            replaceText(doc, text, next.starter)
            const name = String(entry.get('name'))
            const fresh = name === prev.entry || extensionOf(name) === prev.ext
            const others = listFiles(doc).filter((f) => f.id !== entryId).map((f) => f.name)
            if (fresh && !others.includes(next.entry)) entry.set('name', next.entry)
        } else {
            const name = String(entry.get('name'))
            if (extensionOf(name) === prev.ext) {
                const renamed = `${name.slice(0, name.lastIndexOf('.'))}.${next.ext}`
                if (!listFiles(doc).some((f) => f.id !== entryId && f.name === renamed)) entry.set('name', renamed)
            }
        }
    })
}

export interface RunState {
    status?: 'running' | 'done'
    kind?: 'run' | 'tests'
    by?: string
    startedAt?: number
    finishedAt?: number
    runId?: string | null
    result?: string
    error?: string
}

/** Server treats a run older than this as stale (server/src/execute.ts). */
export const STALE_RUN_MS = 30_000

export function isRunning(run: RunState, now = Date.now()): boolean {
    return run.status === 'running' && !!run.startedAt && now - run.startedAt < STALE_RUN_MS
}
