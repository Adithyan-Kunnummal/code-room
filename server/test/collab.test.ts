import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { HocuspocusProvider } from '@hocuspocus/provider'
import { pino } from 'pino'
import * as Y from 'yjs'
import { createCollab } from '../src/collab.ts'
import { addFile, filesMap, LEGACY_TEXT_KEY, listFiles, META_KEY } from '../src/roomDoc.ts'
import type { RoomRole } from '../src/roomStore.ts'
import { MemoryStore, ROOM, seedStore } from './helpers.ts'

let server: Server | undefined
let shutdown: (() => Promise<void>) | undefined
const providers: HocuspocusProvider[] = []

async function start(store: MemoryStore, versionIntervalMs = 60_000) {
    const collab = createCollab({
        verify: async (token) => (token ? { id: token, name: token } : null),
        store,
        logger: pino({ level: 'silent' }),
        allowedOrigins: [],
        debounceMs: 20,
        maxDebounceMs: 50,
        versionIntervalMs,
    })
    server = createServer()
    collab.attach(server)
    await new Promise<void>((r) => server!.listen(0, r))
    shutdown = collab.shutdown
    return { url: `ws://127.0.0.1:${(server.address() as AddressInfo).port}/collab`, collab }
}

function connect(url: string, token: string) {
    const document = new Y.Doc()
    const stateless: string[] = []
    const provider = new HocuspocusProvider({
        url,
        name: ROOM,
        document,
        token,
        onStateless: ({ payload }) => stateless.push(payload),
    })
    providers.push(provider)
    const synced = new Promise<void>((resolve, reject) => {
        provider.on('synced', () => resolve())
        provider.on('authenticationFailed', ({ reason }: { reason: string }) => reject(new Error(reason)))
    })
    return { document, provider, synced, stateless }
}

const fileText = (doc: Y.Doc, id = 'main') => (filesMap(doc).get(id)?.get('text') as Y.Text | undefined)?.toString()

const waitFor = async (check: () => boolean, ms = 3000) => {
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

const users = (ids: string[], role: RoomRole = 'editor') => Object.fromEntries(ids.map((id) => [id, role]))

describe('collab server', () => {
    it('never duplicates content when several clients join at once', async () => {
        const store = seedStore('console.log("hi")', users(['a', 'b', 'c', 'd', 'e']))
        store.loadDelayMs = 30
        const { url } = await start(store)

        const clients = ['a', 'b', 'c', 'd', 'e'].map((u) => connect(url, u))
        await Promise.all(clients.map((c) => c.synced))

        for (const c of clients) {
            expect(listFiles(c.document)).toEqual([{ id: 'main', name: 'main.js', content: 'console.log("hi")' }])
            expect(c.document.getMap(META_KEY).get('language')).toBe('javascript')
        }
    })

    it('migrates a single-file Yjs room to the multi-file layout', async () => {
        const legacy = new Y.Doc()
        legacy.getText(LEGACY_TEXT_KEY).insert(0, 'print(1)')
        legacy.getMap(META_KEY).set('fileName', 'script')
        const store = seedStore('', users(['a']), { state: Y.encodeStateAsUpdate(legacy), language: 'python' })
        const { url } = await start(store)
        const c = connect(url, 'a')
        await c.synced
        expect(listFiles(c.document)).toEqual([{ id: 'main', name: 'script.py', content: 'print(1)' }])
        expect(c.document.getMap(META_KEY).get('entry')).toBe('main')
    })

    it('starts template rooms with the starter code', async () => {
        const store = seedStore('', users(['a']), { templateId: 'two-sum', language: 'python' })
        const { url } = await start(store)
        const c = connect(url, 'a')
        await c.synced
        const files = listFiles(c.document)
        expect(files[0]!.name).toBe('solution.py')
        expect(files[0]!.content).toContain('def two_sum')
        expect(c.document.getMap(META_KEY).get('template')).toBe('two-sum')
    })

    it('persists edits and reloads them without duplication', async () => {
        const store = seedStore('a', users(['a']))
        const { url } = await start(store)

        const first = connect(url, 'a')
        await first.synced
        ;(filesMap(first.document).get('main')!.get('text') as Y.Text).insert(1, 'b')
        await waitFor(() => store.rooms.get(ROOM)?.text === 'ab')
        expect(store.rooms.get(ROOM)).toMatchObject({ fileName: 'main.js', language: 'javascript' })

        first.provider.destroy()
        const second = connect(url, 'a')
        await second.synced
        expect(fileText(second.document)).toBe('ab')
    })

    it('saves an emptied document', async () => {
        const store = seedStore('hello', users(['a']))
        const { url } = await start(store)
        const c = connect(url, 'a')
        await c.synced
        const text = filesMap(c.document).get('main')!.get('text') as Y.Text
        text.delete(0, text.length)
        await waitFor(() => store.rooms.get(ROOM)?.text === '')
    })

    it('syncs new files and the language between clients', async () => {
        const store = seedStore('', users(['a', 'b']))
        const { url } = await start(store)
        const a = connect(url, 'a')
        const b = connect(url, 'b')
        await Promise.all([a.synced, b.synced])
        addFile(a.document, 'f2', 'util.js', 'export const x = 1')
        a.document.getMap(META_KEY).set('language', 'typescript')
        await waitFor(() => fileText(b.document, 'f2') === 'export const x = 1')
        await waitFor(() => b.document.getMap(META_KEY).get('language') === 'typescript')
    })

    it('saves a named version on checkpoint', async () => {
        const store = seedStore('v1', users(['a']))
        const { url } = await start(store)
        const c = connect(url, 'a')
        await c.synced
        c.provider.sendStateless(JSON.stringify({ type: 'checkpoint', label: 'before refactor' }))
        await waitFor(() => store.versions.length === 1)
        expect(store.versions[0]).toMatchObject({ label: 'before refactor', createdBy: 'a', files: [{ name: 'main.js', content: 'v1' }] })
        await waitFor(() => c.stateless.some((p) => p.includes('version-saved')))
    })

    it('saves automatic versions at most once per interval', async () => {
        const store = seedStore('x', users(['a']))
        const { url } = await start(store, 0)
        const c = connect(url, 'a')
        await c.synced
        ;(filesMap(c.document).get('main')!.get('text') as Y.Text).insert(0, 'y')
        await waitFor(() => store.versions.length >= 1)
        expect(store.versions[0]!.label).toBeNull()
    })

    it('rejects users who are not room members', async () => {
        const store = seedStore('secret', users(['a']))
        const { url } = await start(store)
        const outsider = connect(url, 'mallory')
        await expect(outsider.synced).rejects.toThrow()
        expect(listFiles(outsider.document)).toEqual([])
    })

    it('ignores edits from viewers', async () => {
        const store = seedStore('base', { a: 'editor', v: 'viewer' })
        const { url } = await start(store)
        const a = connect(url, 'a')
        const v = connect(url, 'v')
        await Promise.all([a.synced, v.synced])
        ;(filesMap(v.document).get('main')!.get('text') as Y.Text).insert(0, 'hack ')
        ;(filesMap(a.document).get('main')!.get('text') as Y.Text).insert(4, '!')
        await waitFor(() => store.rooms.get(ROOM)?.text === 'base!')
        expect(fileText(a.document)).toBe('base!')
    })

    it('reconnects everyone when an owner changes roles', async () => {
        const store = seedStore('', { o: 'owner', e: 'editor' })
        const { url } = await start(store)
        const o = connect(url, 'o')
        const e = connect(url, 'e')
        await Promise.all([o.synced, e.synced])
        let closed = 0
        e.provider.on('close', () => closed++)
        store.members.set(`${ROOM}:e`, 'viewer')
        o.provider.sendStateless(JSON.stringify({ type: 'members-changed' }))
        await waitFor(() => closed > 0)
    })
})
