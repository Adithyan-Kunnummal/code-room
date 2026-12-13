import { useCallback, useEffect, useRef, useState } from 'react'
import * as Y from 'yjs'
import { HocuspocusProvider } from '@hocuspocus/provider'
import { getAccessToken } from '../lib/supabase'
import {
    COMMENTS_KEY, META_KEY, RUN_KEY, filesMap, listFiles,
    type FileEntry, type LineComment, type RunState,
} from '../lib/roomDoc'

const COLLAB_URL = import.meta.env.VITE_COLLAB_URL ?? 'ws://localhost:3000/collab'

const USER_COLORS = ['#30bced', '#6eeb83', '#ffbc42', '#ecd444', '#ee6352', '#9ac2c9', '#8acb88', '#1be7ff']

export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'offline'
export type SaveState = 'saved' | 'saving' | 'unsaved' | 'error'

export interface Identity {
    id: string
    name: string
    color: string | null
}

/** One entry per user (several tabs collapse into one). */
export interface Peer {
    id: string
    name: string
    color: string
    tabs: number
    fileId: string | null
    line: number | null
    clientId: number
}

export interface RoomMeta {
    language: string
    entry: string
    template: string
}

/** Stable per user, so the same person has the same color in every tab. */
export function colorFor(userId: string) {
    let hash = 0
    for (const ch of userId) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0
    return USER_COLORS[hash % USER_COLORS.length]!
}

function peersOf(states: Map<number, Record<string, unknown>>): Peer[] {
    const byId = new Map<string, Peer>()
    for (const [clientId, state] of states) {
        const u = state.user as { id?: string; name?: string; color?: string } | undefined
        if (!u?.id) continue
        const where = state.where as { fileId?: string; line?: number } | undefined
        const existing = byId.get(u.id)
        if (existing) existing.tabs += 1
        else byId.set(u.id, {
            id: u.id, name: u.name ?? '', color: u.color ?? '#8A9B8C', tabs: 1,
            fileId: where?.fileId ?? null, line: where?.line ?? null, clientId,
        })
    }
    return [...byId.values()]
}

function readMeta(doc: Y.Doc): RoomMeta {
    const meta = doc.getMap(META_KEY)
    return {
        language: String(meta.get('language') ?? 'javascript'),
        entry: String(meta.get('entry') ?? ''),
        template: String(meta.get('template') ?? ''),
    }
}

export function useRoomDoc({ roomId, user, enabled }: { roomId: string; user: Identity | null; enabled: boolean }) {
    // The Editor is keyed by room, so one doc per mount.
    const [doc] = useState(() => new Y.Doc())
    const providerRef = useRef<HocuspocusProvider | null>(null)
    const userRef = useRef(user)
    const versionListeners = useRef(new Set<(label: string | null) => void>())

    const [provider, setProvider] = useState<HocuspocusProvider | null>(null)
    const [status, setStatus] = useState<ConnectionStatus>('connecting')
    const [synced, setSynced] = useState(false)
    const [denied, setDenied] = useState(false)
    const [readOnly, setReadOnly] = useState(false)
    const [saveState, setSaveState] = useState<SaveState>('saved')
    const [files, setFiles] = useState<FileEntry[]>([])
    const [meta, setMeta] = useState<RoomMeta>({ language: 'javascript', entry: '', template: '' })
    const [run, setRun] = useState<RunState>({})
    const [comments, setComments] = useState<LineComment[]>([])
    const [peers, setPeers] = useState<Peer[]>([])

    const publishUser = useCallback(() => {
        const p = providerRef.current
        const u = userRef.current
        if (!p || !u) return
        const color = u.color ?? colorFor(u.id)
        p.setAwarenessField('user', { id: u.id, name: u.name, color, colorLight: `${color}33` })
    }, [])

    const send = useCallback((message: object) => {
        const p = providerRef.current
        if (!p?.synced) return false
        p.sendStateless(JSON.stringify(message))
        return true
    }, [])

    const save = useCallback(() => {
        if (send({ type: 'save' })) setSaveState('saving')
    }, [send])

    useEffect(() => {
        userRef.current = user
        publishUser()
    }, [user, publishUser])

    useEffect(() => {
        if (!enabled) return
        let isSynced = false
        let everConnected = false
        let connected = false

        const p = new HocuspocusProvider({
            url: COLLAB_URL,
            name: roomId,
            document: doc,
            token: getAccessToken,
            onStatus: ({ status }) => {
                connected = status === 'connected'
                if (connected) everConnected = true
                if (!navigator.onLine) setStatus('offline')
                else if (connected) setStatus('connected')
                else setStatus(everConnected ? 'reconnecting' : 'connecting')
            },
            onSynced: ({ state }) => {
                if (!state) return
                isSynced = true
                setSynced(true)
                setProvider(p)
            },
            onAuthenticated: ({ scope }) => setReadOnly(scope === 'readonly'),
            onAuthenticationFailed: () => setDenied(true),
            onStateless: ({ payload }) => {
                try {
                    const message = JSON.parse(payload) as { type?: string; label?: string | null }
                    if (message.type === 'saved') setSaveState('saved')
                    else if (message.type === 'save-error') setSaveState('error')
                    else if (message.type === 'version-saved') versionListeners.current.forEach((fn) => fn(message.label ?? null))
                } catch {
                    // ignore malformed messages
                }
            },
        })
        providerRef.current = p
        publishUser()

        const files = filesMap(doc)
        const metaMap = doc.getMap(META_KEY)
        const runMap = doc.getMap(RUN_KEY)
        const commentList = doc.getArray<LineComment>(COMMENTS_KEY)

        const onFiles = () => setFiles(listFiles(doc))
        const onMeta = () => setMeta(readMeta(doc))
        const onRun = () => setRun(runMap.toJSON() as RunState)
        const onComments = () => setComments(commentList.toArray())
        // observeDeep: renames change a nested map
        files.observeDeep(onFiles)
        metaMap.observe(onMeta)
        runMap.observe(onRun)
        commentList.observe(onComments)

        const onUpdate = (_update: Uint8Array, origin: unknown) => {
            // Only local edits make the doc "unsaved"; remote ones are saved by their author.
            if (isSynced && origin !== p) setSaveState((s) => (s === 'saving' ? s : 'unsaved'))
        }
        doc.on('update', onUpdate)

        const awareness = p.awareness!
        const onAwareness = () => setPeers(peersOf(awareness.getStates()))
        awareness.on('change', onAwareness)

        const onNetwork = () => setStatus(navigator.onLine ? (connected ? 'connected' : 'reconnecting') : 'offline')
        window.addEventListener('online', onNetwork)
        window.addEventListener('offline', onNetwork)

        return () => {
            window.removeEventListener('online', onNetwork)
            window.removeEventListener('offline', onNetwork)
            awareness.off('change', onAwareness)
            doc.off('update', onUpdate)
            files.unobserveDeep(onFiles)
            metaMap.unobserve(onMeta)
            runMap.unobserve(onRun)
            commentList.unobserve(onComments)
            p.destroy()
            providerRef.current = null
        }
    }, [roomId, enabled, doc, publishUser])

    const setWhere = useCallback((fileId: string, line: number) => {
        providerRef.current?.setAwarenessField('where', { fileId, line })
    }, [])

    const checkpoint = useCallback((label: string) => send({ type: 'checkpoint', label }), [send])
    const membersChanged = useCallback(() => send({ type: 'members-changed' }), [send])

    const onVersionSaved = useCallback((fn: (label: string | null) => void) => {
        versionListeners.current.add(fn)
        return () => { versionListeners.current.delete(fn) }
    }, [])

    return {
        doc, provider, status, synced, denied, readOnly, saveState, files, meta, run, comments, peers,
        save, checkpoint, membersChanged, setWhere, onVersionSaved,
    }
}

export type RoomDoc = ReturnType<typeof useRoomDoc>
