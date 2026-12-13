import * as Y from 'yjs'
import { addFile, allFiles, fileText, listFiles, MAX_FILES, replaceText } from './roomDoc'

export const MAX_IMPORT_FILE_BYTES = 100 * 1024

export interface ImportedFile {
    name: string
    content: string
}

/** Add files, overwriting same-named ones. Returns how many were skipped (limit reached). */
export function importFiles(doc: Y.Doc, files: ImportedFile[]): number {
    let skipped = 0
    doc.transact(() => {
        for (const f of files) {
            const existing = listFiles(doc).find((e) => e.name === f.name)
            if (existing) {
                const text = fileText(doc, existing.id)
                if (text) replaceText(doc, text, f.content)
            } else if (listFiles(doc).length < MAX_FILES) {
                addFile(doc, f.name, f.content)
            } else skipped++
        }
    })
    return skipped
}

export async function zipProject(doc: Y.Doc): Promise<Blob> {
    const { zipSync, strToU8 } = await import('fflate')
    const entries: Record<string, Uint8Array> = {}
    for (const f of allFiles(doc)) entries[f.name] = strToU8(f.content)
    return new Blob([zipSync(entries) as Uint8Array<ArrayBuffer>], { type: 'application/zip' })
}

/** Text files from a zip, flattened to base names; binaries, folders and big files are dropped. */
export async function readZip(data: ArrayBuffer): Promise<ImportedFile[]> {
    const { unzipSync, strFromU8 } = await import('fflate')
    const entries = unzipSync(new Uint8Array(data), {
        filter: (f) => !f.name.endsWith('/') && f.originalSize <= MAX_IMPORT_FILE_BYTES && !f.name.includes('__MACOSX'),
    })
    const out: ImportedFile[] = []
    for (const [path, bytes] of Object.entries(entries)) {
        if (bytes.includes(0)) continue
        const name = path.split('/').pop()!
        if (!name || name.startsWith('.')) continue
        out.push({ name, content: strFromU8(bytes) })
    }
    return out
}

export function gistId(input: string): string | null {
    const m = /([0-9a-f]{20,40})\/?$/i.exec(input.trim())
    return m ? m[1]! : null
}

export async function fetchGist(id: string): Promise<ImportedFile[]> {
    const response = await fetch(`https://api.github.com/gists/${id}`, { headers: { Accept: 'application/vnd.github+json' } })
    if (!response.ok) throw new Error(response.status === 404 ? 'Gist not found.' : `GitHub returned ${response.status}.`)
    const gist = (await response.json()) as { files: Record<string, { filename: string; content?: string; truncated?: boolean; size: number }> }
    return Object.values(gist.files)
        .filter((f) => f.content !== undefined && !f.truncated && f.size <= MAX_IMPORT_FILE_BYTES)
        .map((f) => ({ name: f.filename, content: f.content! }))
}

export function downloadBlob(blob: Blob, name: string) {
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = name
    link.click()
    URL.revokeObjectURL(url)
}
