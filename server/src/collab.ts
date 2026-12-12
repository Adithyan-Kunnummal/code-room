import type { IncomingMessage, Server as HttpServer } from 'node:http'
import type { Duplex } from 'node:stream'
import { Hocuspocus, type Document, type WebSocketLike } from '@hocuspocus/server'
import { WebSocketServer, type WebSocket } from 'ws'
import * as Y from 'yjs'
import type { Logger } from 'pino'
import type { AuthUser, VerifyToken } from './auth.ts'
import type { RoomRole, RoomStore } from './roomStore.ts'
import { entryFile, ensureFiles, language, LEGACY_TEXT_KEY, listFiles, META_KEY } from './roomDoc.ts'
import { findTemplate, templateLanguage } from './templates.ts'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export interface CollabOptions {
    verify: VerifyToken
    store: RoomStore
    logger: Logger
    /** Browser origins allowed to open the socket. Empty array allows any (tests only). */
    allowedOrigins: string[]
    debounceMs?: number
    maxDebounceMs?: number
    /** Minimum time between automatic version snapshots of a room. */
    versionIntervalMs?: number
}

interface ConnectionContext {
    user: AuthUser
    role: RoomRole
}

export function snapshotOf(document: Y.Doc) {
    const entry = entryFile(document)
    return {
        state: Y.encodeStateAsUpdate(document),
        text: entry?.content ?? document.getText(LEGACY_TEXT_KEY).toString(),
        fileName: entry?.name ?? String(document.getMap(META_KEY).get('fileName') ?? ''),
        language: language(document),
    }
}

export function createCollab({
    verify,
    store,
    logger,
    allowedOrigins,
    debounceMs = 2000,
    maxDebounceMs = 10_000,
    versionIntervalMs = 5 * 60_000,
}: CollabOptions) {
    const broadcast = (document: Document, message: object) =>
        document.broadcastStateless(JSON.stringify(message))

    const lastVersionAt = new Map<string, number>()

    async function saveVersion(document: Document, roomId: string, label: string | null, createdBy: string | null) {
        await store.saveVersion(roomId, {
            state: Y.encodeStateAsUpdate(document),
            files: listFiles(document).map(({ name, content }) => ({ name, content })),
            label,
            createdBy,
        })
        lastVersionAt.set(roomId, Date.now())
        broadcast(document, { type: 'version-saved', label })
    }

    const hocuspocus: Hocuspocus<ConnectionContext> = new Hocuspocus<ConnectionContext>({
        quiet: true,
        debounce: debounceMs,
        maxDebounce: maxDebounceMs,

        async onAuthenticate({ token, documentName, connectionConfig }) {
            if (!UUID.test(documentName)) throw new Error('Invalid room id')
            const user = await verify(token)
            if (!user) throw new Error('Unauthorized')
            const role = await store.getRole(documentName, user.id)
            if (!role) throw new Error('Not a member of this room')
            if (role === 'viewer') connectionConfig.readOnly = true
            return { user, role }
        },

        // Every client gets the stored Yjs state from the server, so there is no
        // "first user loads the file" election and content can't be duplicated.
        async onLoadDocument({ document, documentName }) {
            const room = await store.load(documentName)
            if (!room) throw new Error('Room not found')
            if (room.state) Y.applyUpdate(document, room.state)

            const template = findTemplate(room.templateId)
            const tlang = templateLanguage(room.language)
            const variant = template && tlang ? template.variants[tlang] : undefined
            // Runs once per room: the server holds a single in-memory doc per room.
            ensureFiles(document, {
                fileName: room.fileName,
                language: room.language,
                legacyText: room.state ? '' : room.text,
                ...(variant ? { starterFiles: [{ name: variant.file, content: variant.starter }] } : {}),
            })
            if (template) document.getMap(META_KEY).set('template', template.id)
            lastVersionAt.set(documentName, Date.now())
        },

        async onStoreDocument({ document, documentName }) {
            try {
                await store.save(documentName, snapshotOf(document))
                broadcast(document, { type: 'saved', at: Date.now() })
            } catch (error) {
                logger.error({ err: error, roomId: documentName }, 'room save failed')
                broadcast(document, { type: 'save-error' })
                throw error
            }
            if (Date.now() - (lastVersionAt.get(documentName) ?? 0) >= versionIntervalMs) {
                await saveVersion(document, documentName, null, null).catch((error) =>
                    logger.error({ err: error, roomId: documentName }, 'version snapshot failed')
                )
            }
        },

        async afterUnloadDocument({ documentName }) {
            lastVersionAt.delete(documentName)
        },

        // Client messages: save (Ctrl+S), checkpoint (named version), members-changed (owner changed roles)
        async onStateless({ payload, document, documentName, connection }) {
            let message: { type?: unknown; label?: unknown }
            try {
                message = JSON.parse(payload)
            } catch {
                return
            }
            const context = connection.context as ConnectionContext
            if (message.type === 'save' && !connection.readOnly) {
                hocuspocus.storeDocumentHooks(
                    document,
                    {
                        instance: hocuspocus,
                        clientsCount: document.getConnectionsCount(),
                        document,
                        documentName,
                        lastContext: context,
                        lastTransactionOrigin: null,
                    },
                    true
                )
            } else if (message.type === 'checkpoint' && !connection.readOnly) {
                const label = typeof message.label === 'string' ? message.label.trim().slice(0, 80) || null : null
                await saveVersion(document, documentName, label ?? 'Checkpoint', context.user.id).catch((error) => {
                    logger.error({ err: error, roomId: documentName }, 'checkpoint failed')
                    broadcast(document, { type: 'version-error' })
                })
            } else if (message.type === 'members-changed') {
                // Re-authenticate everyone so new roles (e.g. viewer = read-only) apply immediately.
                const role = await store.getRole(documentName, context.user.id)
                if (role === 'owner') hocuspocus.closeConnections(documentName)
            }
        },
    })

    const wss = new WebSocketServer({ noServer: true, maxPayload: 10 * 1024 * 1024 })

    // Detect dead sockets that never sent a close frame.
    const alive = new WeakMap<WebSocket, boolean>()
    const heartbeat = setInterval(() => {
        for (const ws of wss.clients) {
            if (alive.get(ws) === false) {
                ws.terminate()
                continue
            }
            alive.set(ws, false)
            ws.ping()
        }
    }, 30_000)
    heartbeat.unref()

    function handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer) {
        const origin = req.headers.origin
        if (allowedOrigins.length > 0 && (!origin || !allowedOrigins.includes(origin))) {
            socket.write('HTTP/1.1 403 Forbidden\r\n\r\n')
            socket.destroy()
            return
        }

        wss.handleUpgrade(req, socket, head, (ws) => {
            const headers = new Headers()
            for (const [key, value] of Object.entries(req.headers)) {
                if (Array.isArray(value)) value.forEach((v) => headers.append(key, v))
                else if (value !== undefined) headers.set(key, value)
            }
            const request = new Request(`http://${req.headers.host ?? 'localhost'}${req.url ?? '/'}`, { headers })
            const connection = hocuspocus.handleConnection(ws as unknown as WebSocketLike, request)

            alive.set(ws, true)
            ws.on('pong', () => {
                alive.set(ws, true)
                connection.touch()
            })
            ws.on('message', (data: Buffer) => {
                connection.handleMessage(new Uint8Array(data.buffer, data.byteOffset, data.byteLength))
            })
            ws.on('close', (code, reason) => {
                connection.handleClose({ code, reason: reason.toString() } as CloseEvent)
            })
            ws.on('error', (error) => logger.warn({ err: error }, 'collab socket error'))
        })
    }

    function attach(server: HttpServer, path = '/collab') {
        server.on('upgrade', (req, socket, head) => {
            const { pathname } = new URL(req.url ?? '/', 'http://localhost')
            if (pathname !== path) {
                socket.destroy()
                return
            }
            handleUpgrade(req, socket, head)
        })
    }

    /** The live doc of a room, if anyone has it open. */
    function getDocument(roomId: string): Document | undefined {
        const document = hocuspocus.documents.get(roomId)
        return document && !document.isLoading ? document : undefined
    }

    /** Close all sockets and wait (up to timeoutMs) for pending saves to finish. */
    async function shutdown(timeoutMs = 5000) {
        clearInterval(heartbeat)
        hocuspocus.closeConnections()
        hocuspocus.flushPendingStores()
        const deadline = Date.now() + timeoutMs
        while (hocuspocus.getDocumentsCount() > 0 && Date.now() < deadline) {
            await new Promise((r) => setTimeout(r, 50))
        }
        wss.close()
    }

    return { hocuspocus, attach, getDocument, shutdown }
}

export type Collab = ReturnType<typeof createCollab>
