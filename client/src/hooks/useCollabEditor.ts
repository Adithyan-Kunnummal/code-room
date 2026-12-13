import { useCallback, useEffect, useRef, useState } from 'react'
import * as Y from 'yjs'
import { HocuspocusProvider } from '@hocuspocus/provider'
import { yCollab } from 'y-codemirror.next'
import { javascript } from '@codemirror/lang-javascript'
import { Compartment, EditorState, Prec } from '@codemirror/state'
import { EditorView, keymap } from '@codemirror/view'
import { basicSetup } from 'codemirror'
import { oneDark } from '@codemirror/theme-one-dark'
import { getAccessToken } from '../lib/supabase'

/** Shared type names in the room's Y.Doc. Must match server/src/collab.ts. */
const TEXT_KEY = 'codemirror'
const META_KEY = 'meta'

const COLLAB_URL = import.meta.env.VITE_COLLAB_URL ?? 'ws://localhost:3000/collab'

const USER_COLORS = [
    { color: '#30bced', light: '#30bced33' },
    { color: '#6eeb83', light: '#6eeb8333' },
    { color: '#ffbc42', light: '#ffbc4233' },
    { color: '#ecd444', light: '#ecd44433' },
    { color: '#ee6352', light: '#ee635233' },
    { color: '#9ac2c9', light: '#9ac2c933' },
    { color: '#8acb88', light: '#8acb8833' },
    { color: '#1be7ff', light: '#1be7ff33' }
]

export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'offline'
export type SaveState = 'saved' | 'saving' | 'unsaved' | 'error'

export interface OnlineUser {
    id: string
    name: string
    color: string
    tabs: number
}

interface CollabIdentity {
    id: string
    name: string
}

interface Options {
    roomId: string
    user: CollabIdentity | null
    /** Connect only once the room membership is confirmed. */
    enabled: boolean
}

/** Stable per user, so the same person has the same cursor color in every tab. */
function colorFor(userId: string) {
    let hash = 0
    for (const ch of userId) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0
    return USER_COLORS[hash % USER_COLORS.length]!
}

function onlineUsers(states: Map<number, Record<string, unknown>>): OnlineUser[] {
    const byId = new Map<string, OnlineUser>()
    for (const state of states.values()) {
        const u = state.user as { id?: string; name?: string; color?: string } | undefined
        if (!u?.id) continue
        const existing = byId.get(u.id)
        if (existing) existing.tabs += 1
        else byId.set(u.id, { id: u.id, name: u.name ?? '', color: u.color ?? '#8A9B8C', tabs: 1 })
    }
    return [...byId.values()]
}

export function useCollabEditor({ roomId, user, enabled }: Options) {
    const parentRef = useRef<HTMLDivElement>(null)
    const providerRef = useRef<HocuspocusProvider | null>(null)
    const viewRef = useRef<EditorView | null>(null)
    const metaRef = useRef<Y.Map<unknown> | null>(null)
    const userRef = useRef<CollabIdentity | null>(user)

    const [status, setStatus] = useState<ConnectionStatus>('connecting')
    const [synced, setSynced] = useState(false)
    const [denied, setDenied] = useState(false)
    const [readOnly, setReadOnly] = useState(false)
    const [saveState, setSaveState] = useState<SaveState>('saved')
    const [fileName, setFileName] = useState('')
    const [users, setUsers] = useState<OnlineUser[]>([])

    const publishUser = useCallback(() => {
        const provider = providerRef.current
        const u = userRef.current
        if (!provider || !u) return
        const { color, light } = colorFor(u.id)
        provider.setAwarenessField('user', { id: u.id, name: u.name, color, colorLight: light })
    }, [])

    const save = useCallback(() => {
        const provider = providerRef.current
        if (!provider?.synced) return
        setSaveState('saving')
        provider.sendStateless(JSON.stringify({ type: 'save' }))
    }, [])

    // Keep the awareness identity current (name changes, sign-in)
    useEffect(() => {
        userRef.current = user
        publishUser()
    }, [user, publishUser])

    useEffect(() => {
        const parent = parentRef.current
        if (!enabled || !parent) return

        const ydoc = new Y.Doc()
        const ytext = ydoc.getText(TEXT_KEY)
        const meta = ydoc.getMap(META_KEY)
        metaRef.current = meta
        let isSynced = false
        let everConnected = false
        let connected = false

        const readOnlyCompartment = new Compartment()

        const provider = new HocuspocusProvider({
            url: COLLAB_URL,
            name: roomId,
            document: ydoc,
            token: getAccessToken,
            onStatus: ({ status }) => {
                connected = status === 'connected'
                if (connected) everConnected = true
                if (!navigator.onLine) setStatus('offline')
                else if (status === 'connected') setStatus('connected')
                else setStatus(everConnected ? 'reconnecting' : 'connecting')
            },
            onSynced: ({ state }) => {
                if (!state) return
                isSynced = true
                setSynced(true)
            },
            onAuthenticated: ({ scope }) => {
                const ro = scope === 'readonly'
                setReadOnly(ro)
                viewRef.current?.dispatch({
                    effects: readOnlyCompartment.reconfigure([EditorState.readOnly.of(ro), EditorView.editable.of(!ro)]),
                })
            },
            onAuthenticationFailed: () => setDenied(true),
            onStateless: ({ payload }) => {
                try {
                    const message = JSON.parse(payload) as { type?: string }
                    if (message.type === 'saved') setSaveState('saved')
                    else if (message.type === 'save-error') setSaveState('error')
                } catch {
                    // ignore malformed messages
                }
            },
        })
        providerRef.current = provider
        publishUser()

        const undoManager = new Y.UndoManager(ytext)
        const view = new EditorView({
            parent,
            state: EditorState.create({
                doc: ytext.toString(),
                extensions: [
                    basicSetup,
                    javascript(),
                    oneDark,
                    readOnlyCompartment.of([]),
                    Prec.high(keymap.of([{ key: 'Mod-s', preventDefault: true, run: () => { save(); return true } }])),
                    yCollab(ytext, provider.awareness!, { undoManager }),
                ],
            }),
        })
        viewRef.current = view

        const onMeta = () => setFileName(String(meta.get('fileName') ?? ''))
        meta.observe(onMeta)

        const onUpdate = () => {
            if (isSynced) setSaveState((s) => (s === 'saving' ? s : 'unsaved'))
        }
        ydoc.on('update', onUpdate)

        const awareness = provider.awareness!
        const onAwareness = () => setUsers(onlineUsers(awareness.getStates()))
        awareness.on('change', onAwareness)

        const onNetwork = () => setStatus(navigator.onLine ? (connected ? 'connected' : 'reconnecting') : 'offline')
        window.addEventListener('online', onNetwork)
        window.addEventListener('offline', onNetwork)

        return () => {
            window.removeEventListener('online', onNetwork)
            window.removeEventListener('offline', onNetwork)
            awareness.off('change', onAwareness)
            ydoc.off('update', onUpdate)
            meta.unobserve(onMeta)
            view.destroy()
            provider.destroy()
            ydoc.destroy()
            viewRef.current = null
            providerRef.current = null
            metaRef.current = null
        }
    }, [roomId, enabled, publishUser, save])

    const rename = useCallback(
        (name: string) => {
            metaRef.current?.set('fileName', name)
            save()
        },
        [save]
    )

    const getText = useCallback(() => viewRef.current?.state.doc.toString() ?? '', [])

    return { parentRef, status, synced, denied, readOnly, saveState, fileName, users, save, rename, getText }
}
