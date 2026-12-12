export type RoomRole = 'owner' | 'editor' | 'viewer'

export interface StoredRoom {
    /** Encoded Yjs state, or null for rooms saved before Yjs persistence. */
    state: Uint8Array | null
    /** Plain-text content (legacy source, and kept up to date for downloads/previews). */
    text: string
    fileName: string
}

export interface RoomSnapshot {
    state: Uint8Array
    text: string
    fileName: string
}

export interface RoomStore {
    getRole(roomId: string, userId: string): Promise<RoomRole | null>
    load(roomId: string): Promise<StoredRoom | null>
    save(roomId: string, snapshot: RoomSnapshot): Promise<void>
}
