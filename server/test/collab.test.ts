import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { HocuspocusProvider } from '@hocuspocus/provider'
import { pino } from 'pino'
import * as Y from 'yjs'
import { createCollab, META_KEY, TEXT_KEY } from '../src/collab.ts'
import type { RoomRole, RoomSnapshot, RoomStore, StoredRoom } from '../src/roomStore.ts'

const ROOM = '11111111-1111-4111-8111-111111111111'

class MemoryStore implements RoomStore {
    rooms = new Map<string, StoredRoom>()
    members = new Map<string, RoomRole>()
    saves: RoomSnapshot[] = []

    async getRole(roomId: string, userId: string) {
        return this.members.get(`${roomId}:${userId}`) ?? null
    }
    async load(roomId: string) {
        // Simulate DB latency so concurrent joins overlap
        await new Promise((r) => setTimeout(r, 30))
        return this.rooms.get(roomId) ?? null
    }
    async save(roomId: string, snapshot: RoomSnapshot) {
        this.saves.push(snapshot)
        this.rooms.set(roomId, { ...snapshot })
    }
}

let server: Server | undefined
let shutdown: (() => Promise<void>) | undefined
const providers: HocuspocusProvider[] = []

async function start(store: MemoryStore) {
    const collab = createCollab({
        verify: async (token) => (token ? { id: token } : null),
        store,
        logger: pino({ level: 'silent' }),
        allowedOrigins: [],
        debounceMs: 20,
        maxDebounceMs: 50,
    })
    server = createServer()
    collab.attach(server)
    await new Promise<void>((r) => server!.listen(0, r))
    shutdown = collab.shutdown
    return `ws://127.0.0.1:${(server.address() as AddressInfo).port}/collab`
}

function connect(url: string, token: string) {
    const document = new Y.Doc()
    let failed = ''
    const provider = new HocuspocusProvider({
        url,
        name: ROOM,
        document,
        token,
        onAuthenticationFailed: ({ reason }) => {
            failed = reason
        },
    })
    providers.push(provider)
    const synced = new Promise<void>((resolve, reject) => {
        provider.on('synced', () => resolve())
        provider.on('authenticationFailed', ({ reason }: { reason: string }) => reject(new Error(reason)))
    })
    return { document, provider, synced, failed: () => failed }
}

const waitFor = async (check: () => boolean, ms = 2000) => {
    const end = Date.now() + ms
    while (!check()) {
        if (Date.now() > end) throw new Error('timed out')
        await new Promise((r) => setTimeout(r, 10))
    }
}

afterEach(async () => {
    providers.splice(0).forEach((p) => p.destroy())
    await shutdown?.()
    await new Promise<void>((r) => (server ? server.close(() => r()) : r()))
    server = undefined
})

function seed(text: string, users: Record<string, RoomRole>) {
    const store = new MemoryStore()
    store.rooms.set(ROOM, { state: null, text, fileName: 'main' })
    for (const [id, role] of Object.entries(users)) store.members.set(`${ROOM}:${id}`, role)
    return store
}

describe('collab server', () => {
    it('never duplicates content when several clients join at once', async () => {
        const store = seed('console.log("hi")', { a: 'editor', b: 'editor', c: 'editor', d: 'editor', e: 'editor' })
        const url = await start(store)

        const clients = ['a', 'b', 'c', 'd', 'e'].map((u) => connect(url, u))
        await Promise.all(clients.map((c) => c.synced))

        for (const c of clients) {
            expect(c.document.getText(TEXT_KEY).toString()).toBe('console.log("hi")')
            expect(c.document.getMap(META_KEY).get('fileName')).toBe('main')
        }
    })

    it('loads saved Yjs state for a single client and persists edits', async () => {
        const store = seed('a', { a: 'editor' })
        const url = await start(store)

        const first = connect(url, 'a')
        await first.synced
        first.document.getText(TEXT_KEY).insert(1, 'b')
        await waitFor(() => store.rooms.get(ROOM)?.text === 'ab')
        expect(store.rooms.get(ROOM)?.state).toBeInstanceOf(Uint8Array)

        // Reload: a fresh client gets the stored state, not a duplicate
        first.provider.destroy()
        const second = connect(url, 'a')
        await second.synced
        expect(second.document.getText(TEXT_KEY).toString()).toBe('ab')
    })

    it('saves an emptied document', async () => {
        const store = seed('hello', { a: 'editor' })
        const url = await start(store)
        const c = connect(url, 'a')
        await c.synced
        const text = c.document.getText(TEXT_KEY)
        text.delete(0, text.length)
        await waitFor(() => store.rooms.get(ROOM)?.text === '')
    })

    it('syncs file name renames between clients', async () => {
        const store = seed('', { a: 'editor', b: 'editor' })
        const url = await start(store)
        const a = connect(url, 'a')
        const b = connect(url, 'b')
        await Promise.all([a.synced, b.synced])
        a.document.getMap(META_KEY).set('fileName', 'renamed')
        await waitFor(() => b.document.getMap(META_KEY).get('fileName') === 'renamed')
        await waitFor(() => store.rooms.get(ROOM)?.fileName === 'renamed')
    })

    it('rejects users who are not room members', async () => {
        const store = seed('secret', { a: 'editor' })
        const url = await start(store)
        const outsider = connect(url, 'mallory')
        await expect(outsider.synced).rejects.toThrow()
        expect(outsider.document.getText(TEXT_KEY).toString()).toBe('')
    })

    it('ignores edits from viewers', async () => {
        const store = seed('base', { a: 'editor', v: 'viewer' })
        const url = await start(store)
        const a = connect(url, 'a')
        const v = connect(url, 'v')
        await Promise.all([a.synced, v.synced])
        v.document.getText(TEXT_KEY).insert(0, 'hack ')
        a.document.getText(TEXT_KEY).insert(4, '!')
        await waitFor(() => store.rooms.get(ROOM)?.text === 'base!')
        expect(a.document.getText(TEXT_KEY).toString()).toBe('base!')
    })
})
