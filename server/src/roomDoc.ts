import * as Y from 'yjs'
import { languageInfo } from './languages.ts'

/**
 * Shared types inside each room's Y.Doc. Must match client/src/lib/roomDoc.ts.
 *
 * files:  Y.Map<fileId, Y.Map{ name: string, text: Y.Text }>
 * meta:   Y.Map{ language, entry (fileId), fileName (legacy) }
 * run:    Y.Map{ status, by, startedAt, kind, result, runId } (shared run output)
 * comments: Y.Array<Comment>
 */
export const LEGACY_TEXT_KEY = 'codemirror'
export const FILES_KEY = 'files'
export const META_KEY = 'meta'
export const RUN_KEY = 'run'
export const COMMENTS_KEY = 'comments'

export interface DocFile {
    id: string
    name: string
    content: string
}

export function filesMap(doc: Y.Doc) {
    return doc.getMap<Y.Map<unknown>>(FILES_KEY)
}

export function addFile(doc: Y.Doc, id: string, name: string, content: string) {
    const file = new Y.Map<unknown>()
    const text = new Y.Text()
    text.insert(0, content)
    file.set('name', name)
    file.set('text', text)
    filesMap(doc).set(id, file)
}

export function listFiles(doc: Y.Doc): DocFile[] {
    const out: DocFile[] = []
    filesMap(doc).forEach((file, id) => {
        const text = file.get('text')
        out.push({ id, name: String(file.get('name') ?? id), content: text instanceof Y.Text ? text.toString() : '' })
    })
    return out.sort((a, b) => a.name.localeCompare(b.name))
}

export function language(doc: Y.Doc): string {
    return String(doc.getMap(META_KEY).get('language') ?? 'javascript')
}

/** Files ordered for Piston: the entry file first (Piston runs the first file). */
export function runFiles(doc: Y.Doc): DocFile[] {
    const files = listFiles(doc)
    const entry = String(doc.getMap(META_KEY).get('entry') ?? '')
    const i = files.findIndex((f) => f.id === entry)
    if (i > 0) files.unshift(...files.splice(i, 1))
    return files
}

export function entryFile(doc: Y.Doc): DocFile | undefined {
    return runFiles(doc)[0]
}

/**
 * Bring a loaded doc to the multi-file shape. Rooms saved before multi-file
 * support keep their text in the legacy Y.Text; it becomes the entry file.
 */
export function ensureFiles(
    doc: Y.Doc,
    opts: { fileName: string; language: string; legacyText: string; starterFiles?: { name: string; content: string }[] }
) {
    const meta = doc.getMap(META_KEY)
    if (!meta.has('language')) meta.set('language', opts.language)
    const files = filesMap(doc)
    if (files.size > 0) return

    const info = languageInfo(String(meta.get('language')))
    const legacy = doc.getText(LEGACY_TEXT_KEY).toString() || opts.legacyText
    if (!legacy && opts.starterFiles?.length) {
        opts.starterFiles.forEach((f, i) => addFile(doc, `f${i + 1}`, f.name, f.content))
    } else {
        const base = (meta.get('fileName') as string | undefined) || opts.fileName
        const name = base ? (base.includes('.') ? base : `${base}.${info.ext}`) : info.entry
        addFile(doc, 'main', name, legacy || info.starter)
    }
    meta.set('entry', files.has('main') ? 'main' : 'f1')
}

export type RunStatus = 'running' | 'done'

export function setRunState(doc: Y.Doc, state: Record<string, unknown>) {
    const run = doc.getMap(RUN_KEY)
    doc.transact(() => {
        run.clear()
        for (const [k, v] of Object.entries(state)) run.set(k, v)
    }, 'server')
}

export function runState(doc: Y.Doc) {
    return doc.getMap(RUN_KEY).toJSON() as { status?: RunStatus; startedAt?: number }
}
