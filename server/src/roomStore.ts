export type RoomRole = 'owner' | 'editor' | 'viewer'

export interface StoredRoom {
    /** Encoded Yjs state, or null for rooms saved before Yjs persistence. */
    state: Uint8Array | null
    /** Plain-text content (legacy source, and kept up to date for downloads/previews). */
    text: string
    fileName: string
    language: string
    templateId: string | null
}

export interface RoomSnapshot {
    state: Uint8Array
    text: string
    fileName: string
    language: string
}

export interface VersionSnapshot {
    state: Uint8Array
    files: { name: string; content: string }[]
    label: string | null
    createdBy: string | null
}

export interface RunRecord {
    roomId: string
    userId: string
    kind: 'run' | 'tests'
    language: string
    version: string
    files: { name: string; content: string }[]
    stdin: string
    stdout: string
    stderr: string
    exitCode: number | null
    signal: string | null
    durationMs: number
    summary?: unknown
}

export interface RoomStore {
    getRole(roomId: string, userId: string): Promise<RoomRole | null>
    load(roomId: string): Promise<StoredRoom | null>
    save(roomId: string, snapshot: RoomSnapshot): Promise<void>
    saveVersion(roomId: string, version: VersionSnapshot): Promise<void>
    insertRun(run: RunRecord): Promise<string | null>
    insertAssistantMessage(msg: { id: string; roomId: string; userId: string; content: string }): Promise<void>
}
