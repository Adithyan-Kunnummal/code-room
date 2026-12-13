export const FILE_EXTENSION = '.js'
export const MAX_FILE_NAME_LENGTH = 64

const FORBIDDEN = /[/\\:*?"<>|]/

export type FileNameCheck = { ok: true; name: string } | { ok: false; error: string }

/** Trim, drop a trailing extension, and reject names that can't be used as a file name. */
export function validateFileName(input: string, extension = FILE_EXTENSION): FileNameCheck {
    let name = input.trim()
    if (name.toLowerCase().endsWith(extension)) name = name.slice(0, -extension.length).trim()
    if (!name) return { ok: false, error: 'Name is required.' }
    if (name.length > MAX_FILE_NAME_LENGTH) return { ok: false, error: `Use at most ${MAX_FILE_NAME_LENGTH} characters.` }
    if (FORBIDDEN.test(name)) return { ok: false, error: 'These characters are not allowed: / \\ : * ? " < > |' }
    return { ok: true, name }
}

export function downloadName(fileName: string, extension = FILE_EXTENSION): string {
    const check = validateFileName(fileName, extension)
    return `${check.ok ? check.name : 'untitled'}${extension}`
}
