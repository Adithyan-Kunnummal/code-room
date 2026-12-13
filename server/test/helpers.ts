import * as Y from 'yjs'
import type { RoomRole, RoomSnapshot, RoomStore, RunRecord, StoredRoom, VersionSnapshot } from '../src/roomStore.ts'
import { addFile, META_KEY } from '../src/roomDoc.ts'

export const ROOM = '11111111-1111-4111-8111-111111111111'

export class MemoryStore implements RoomStore {
    rooms = new Map<string, StoredRoom>()
    members = new Map<string, RoomRole>()
    saves: RoomSnapshot[] = []
    versions: VersionSnapshot[] = []
    runs: RunRecord[] = []
    assistant: { id: string; roomId: string; userId: string; content: string }[] = []
    loadDelayMs = 0

    async getRole(roomId: string, userId: string) {
        return this.members.get(`${roomId}:${userId}`) ?? null
    }
    async load(roomId: string) {
        if (this.loadDelayMs) await new Promise((r) => setTimeout(r, this.loadDelayMs))
        return this.rooms.get(roomId) ?? null
    }
    async save(roomId: string, snapshot: RoomSnapshot) {
        this.saves.push(snapshot)
        const prev = this.rooms.get(roomId)
        this.rooms.set(roomId, { templateId: prev?.templateId ?? null, ...snapshot })
    }
    async saveVersion(_roomId: string, version: VersionSnapshot) {
        this.versions.push(version)
    }
    async insertRun(run: RunRecord) {
        this.runs.push(run)
        return `run-${this.runs.length}`
    }
    async insertAssistantMessage(msg: { id: string; roomId: string; userId: string; content: string }) {
        this.assistant.push(msg)
    }
}

export function seedStore(text: string, users: Record<string, RoomRole>, extra: Partial<StoredRoom> = {}) {
    const store = new MemoryStore()
    store.rooms.set(ROOM, { state: null, text, fileName: 'main', language: 'javascript', templateId: null, ...extra })
    for (const [id, role] of Object.entries(users)) store.members.set(`${ROOM}:${id}`, role)
    return store
}

/** A loaded room doc for route tests (Hocuspocus' Document extends Y.Doc). */
export function roomDoc(files: Record<string, string>, language = 'javascript', template?: string) {
    const doc = new Y.Doc()
    Object.entries(files).forEach(([name, content], i) => addFile(doc, `f${i}`, name, content))
    const meta = doc.getMap(META_KEY)
    meta.set('language', language)
    meta.set('entry', 'f0')
    if (template) meta.set('template', template)
    return doc
}
