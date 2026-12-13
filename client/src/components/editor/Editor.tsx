import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Group, Panel, Separator } from 'react-resizable-panels'
import { X } from 'lucide-react'

import { UserAuth } from '../../context/AuthContext'
import { useProfile } from '../../context/ProfileContext'
import { useToast } from '../../context/toastContext'
import { supabase } from '../../lib/supabase'
import { cn } from '../../lib/cn'
import { errorMessage } from '../../lib/api'
import { canFormat, formatCode, LANGUAGES } from '../../lib/languages'
import { isRunning, switchLanguage } from '../../lib/roomDoc'
import { downloadBlob, zipProject } from '../../lib/projectFiles'
import type { Block } from '../../lib/markdown'
import type { RoomRow } from '../../lib/database.types'
import { useRoomDoc } from '../../hooks/useRoomDoc'
import { useCodeView } from '../../hooks/useCodeView'
import { useCodeRunner } from '../../hooks/useCodeRunner'
import { useRealtimeChat } from '../../hooks/useRealtimeChat'
import { useAssistant, type AiAction } from '../../hooks/useAssistant'
import { useServerConfig } from '../../hooks/useServerConfig'
import { useMembers } from '../../hooks/useMembers'
import { useHuddle } from '../../hooks/useHuddle'
import { useMediaQuery } from '../../hooks/useMediaQuery'

import EditorHeader from './EditorHeader'
import FileTree from './FileTree'
import OutputPanel from './OutputPanel'
import RunHistory from './RunHistory'
import ProblemPanel from './ProblemPanel'
import NotesPanel from './NotesPanel'
import HistoryPanel from './HistoryPanel'
import MembersPanel from './MembersPanel'
import CommentsPanel from './CommentsPanel'
import DiffModal from './DiffModal'
import CommandPalette, { HelpOverlay, type Command } from './CommandPalette'
import { RealtimeChat } from '../chat/RealtimeChat'
import SettingsModal from '../SettingsModal'
import { Avatar, PromptModal } from '../Modal'

type RoomInfo = Pick<RoomRow, 'room_id' | 'slug' | 'name' | 'locked' | 'template_id'>
type Access = { state: 'checking' } | { state: 'missing' } | { state: 'ok'; room: RoomInfo }
type TopTab = 'files' | 'output' | 'runs' | 'problem'
type BottomTab = 'chat' | 'comments' | 'history' | 'members' | 'notes'
type Overlay = 'palette' | 'help' | 'settings' | 'rename-room' | null

function RoomMessage({ title, detail }: { title: string; detail: string }) {
    return (
        <div className="min-h-screen bg-panel text-white flex items-center justify-center px-4">
            <div className="max-w-md w-full bg-surface rounded-2xl p-8 border border-accent text-center">
                <h1 className="text-2xl font-bold">{title}</h1>
                <p className="mt-2 text-muted">{detail}</p>
                <Link to="/" className="mt-6 inline-block bg-accent hover:bg-accent-hover px-4 py-2 rounded-lg">
                    Back to home
                </Link>
            </div>
        </div>
    )
}

function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: ReactNode }[]; value: T; onChange: (t: T) => void }) {
    return (
        <div role="tablist" className="h-10 shrink-0 border-b border-accent flex items-stretch overflow-x-auto">
            {tabs.map((t) => (
                <button
                    key={t.id}
                    role="tab"
                    aria-selected={value === t.id}
                    onClick={() => onChange(t.id)}
                    className={cn('px-3 text-sm whitespace-nowrap border-b-2', value === t.id ? 'border-white' : 'border-transparent text-muted hover:text-white')}
                >
                    {t.label}
                </button>
            ))}
        </div>
    )
}

const separatorClass = 'bg-accent data-[separator=hover]:bg-muted data-[separator=active]:bg-muted'

/** `roomParam` is a slug (brave-otter-42) or a room UUID. */
export default function Editor({ roomParam }: { roomParam: string }) {
    const { user, loading } = UserAuth()
    const profile = useProfile()
    const toast = useToast()
    const narrow = useMediaQuery('(max-width: 899px)')

    const [access, setAccess] = useState<Access>({ state: 'checking' })
    const [infoVersion, setInfoVersion] = useState(0)
    const [chosenFile, setChosenFile] = useState<string | null>(null)
    const [openIds, setOpenIds] = useState<string[]>([])
    const [following, setFollowing] = useState<string | null>(null)
    const [topTab, setTopTab] = useState<TopTab>('output')
    const [bottomTab, setBottomTab] = useState<BottomTab>('chat')
    const [seenMessages, setSeenMessages] = useState(0)
    const [overlay, setOverlay] = useState<Overlay>(null)
    const [suggestion, setSuggestion] = useState<{ fileName: string; current: string; proposed: string } | null>(null)
    const [stdin, setStdin] = useState('')
    const [args, setArgs] = useState('')

    const userId = user?.id ?? ''
    const identity = useMemo(
        () => (userId ? { id: userId, name: profile.name, color: profile.color } : null),
        [userId, profile.name, profile.color]
    )
    const chatUser = useMemo(() => ({ id: userId, name: profile.name }), [userId, profile.name])

    // Visiting a room link directly (shared link, refresh) records membership too.
    useEffect(() => {
        if (loading || !userId) return
        let cancelled = false
        async function join() {
            const { data: roomId, error } = await supabase.rpc('join_room', { input_room_id: roomParam })
            if (cancelled) return
            if (error || !roomId) {
                if (error) toast(`Could not join room: ${error.message}`)
                setAccess({ state: 'missing' })
                return
            }
            const { data: room } = await supabase
                .from('rooms')
                .select('room_id, slug, name, locked, template_id')
                .eq('room_id', roomId)
                .single()
            if (cancelled || !room) return
            setAccess({ state: 'ok', room })
            // Show the readable URL without remounting the room.
            if (roomParam !== room.slug) window.history.replaceState(window.history.state, '', `/room/${room.slug}`)
        }
        join()
        return () => { cancelled = true }
    }, [roomParam, userId, loading, toast, infoVersion])

    const room = access.state === 'ok' ? access.room : null
    const roomId = room?.room_id ?? ''
    const enabled = !!room

    const doc = useRoomDoc({ roomId, user: identity, enabled })
    const config = useServerConfig(enabled)
    const runner = useCodeRunner(roomId)
    const chat = useRealtimeChat({ roomId, user: chatUser })
    const { members, reload: reloadMembers } = useMembers(roomId || null, enabled)
    const huddle = useHuddle(roomId, toast)

    const myRole = members.find((m) => m.userId === userId)?.role ?? null
    const readOnly = doc.readOnly || myRole === 'viewer'
    const template = config.templates.find((t) => t.id === (doc.meta.template || room?.template_id))

    // Active file: the followed user's file, else the one picked, else the entry file.
    const followed = following ? doc.peers.find((p) => p.id === following) : undefined
    const exists = (id: string | null | undefined): id is string => !!id && doc.files.some((f) => f.id === id)
    const activeId = exists(followed?.fileId) ? followed.fileId : exists(chosenFile) ? chosenFile : exists(doc.meta.entry) ? doc.meta.entry : doc.files[0]?.id ?? null
    const activeName = doc.files.find((f) => f.id === activeId)?.name ?? ''
    const tabs = doc.files.filter((f) => openIds.includes(f.id) || f.id === activeId)

    const running = isRunning(doc.run) || runner.pending

    const run = useCallback(() => {
        if (readOnly || running) return
        setTopTab('output')
        runner.run(stdin, args.split(/\s+/).filter(Boolean))
    }, [readOnly, running, runner, stdin, args])

    const runTests = useCallback(() => {
        if (readOnly || running) return
        setTopTab('output')
        runner.runTests()
    }, [readOnly, running, runner])

    const { parentRef: editorRef, ...view } = useCodeView({
        doc: doc.doc,
        provider: doc.provider,
        fileId: activeId,
        fileName: activeName,
        readOnly,
        theme: profile.prefs.theme ?? 'dark',
        fontSize: profile.prefs.fontSize ?? 14,
        comments: doc.comments,
        handlers: {
            save: doc.save,
            run,
            format: () => format(),
            palette: () => setOverlay('palette'),
            commentAt: () => setBottomTab('comments'),
            where: doc.setWhere,
        },
    })

    // Follow mode: track the followed user's line.
    const followedLine = followed?.line
    useEffect(() => {
        if (followedLine) view.goToLine(followedLine, false)
    }, [followedLine, activeId, view])

    const assistant = useAssistant({ roomId, user: chatUser, publishDraft: chat.publishDraft, onError: toast })
    const ask = useCallback(
        (action: AiAction, prompt?: string) => {
            setBottomTab('chat')
            const selection = view.getSelection().text
            assistant.ask(action, {
                ...(activeId ? { fileId: activeId } : {}),
                ...(selection ? { selection } : {}),
                ...(prompt ? { prompt } : {}),
            })
        },
        [assistant, view, activeId]
    )

    const applySuggestion = useCallback(
        (block: Block) => setSuggestion({ fileName: activeName, current: view.getText(), proposed: block.content.endsWith('\n') ? block.content : `${block.content}\n` }),
        [activeName, view]
    )

    useEffect(() => {
        if (doc.saveState === 'error') toast('Saving failed. Your changes are kept on the server; press Save to retry.')
    }, [doc.saveState, toast])

    useEffect(() => {
        if (runner.error) toast(runner.error)
    }, [runner.error, toast])

    async function format() {
        if (readOnly || !canFormat(activeName)) {
            toast('Formatting is available for JavaScript and TypeScript files.', 'info')
            return
        }
        try {
            view.replaceAll(await formatCode(activeName, view.getText()))
        } catch (error) {
            toast(`Could not format: ${errorMessage(error).split('\n')[0]}`)
        }
    }

    function openFile(id: string) {
        setFollowing(null)
        setChosenFile(id)
        setOpenIds((ids) => (ids.includes(id) ? ids : [...ids, id]))
    }

    function closeTab(id: string) {
        setOpenIds((ids) => ids.filter((x) => x !== id))
        if (activeId === id) setChosenFile(tabs.find((t) => t.id !== id)?.id ?? null)
    }

    function jump(fileId: string, line: number) {
        openFile(fileId)
        // The view for a newly opened file is created on the next render.
        setTimeout(() => view.goToLine(line), 0)
    }

    function switchBottom(tab: BottomTab) {
        if (bottomTab === 'chat') setSeenMessages(chat.messages.length)
        setBottomTab(tab)
    }

    async function copyLink() {
        try {
            await navigator.clipboard.writeText(`${window.location.origin}/room/${room?.slug ?? roomParam}`)
            toast('Room link copied.', 'success')
        } catch {
            toast('Could not copy to the clipboard.')
        }
    }

    function membersChanged() {
        reloadMembers()
        setInfoVersion((v) => v + 1)
        doc.membersChanged()
    }

    const commands: Command[] = [
        { id: 'run', label: 'Run', shortcut: 'Ctrl+Enter', run },
        ...(template ? [{ id: 'tests', label: 'Run tests', run: runTests }] : []),
        { id: 'save', label: 'Save', shortcut: 'Ctrl+S', run: doc.save },
        { id: 'format', label: 'Format file', shortcut: 'Shift+Alt+F', run: format },
        { id: 'rename', label: 'Rename room', run: () => setOverlay('rename-room') },
        { id: 'copy', label: 'Copy room link', run: copyLink },
        { id: 'zip', label: 'Download project as zip', run: async () => downloadBlob(await zipProject(doc.doc), `${room?.slug ?? 'project'}.zip`) },
        { id: 'theme', label: `Switch to ${profile.prefs.theme === 'light' ? 'dark' : 'light'} editor theme`, run: () => profile.update({ prefs: { theme: profile.prefs.theme === 'light' ? 'dark' : 'light' } }) },
        { id: 'settings', label: 'Settings', run: () => setOverlay('settings') },
        { id: 'help', label: 'Keyboard shortcuts', shortcut: '?', run: () => setOverlay('help') },
        ...(readOnly ? [] : (config.runtimes ?? LANGUAGES).map((l) => ({ id: `lang-${l.id}`, label: `Language: ${l.label}`, run: () => switchLanguage(doc.doc, l.id) }))),
    ]

    // Global shortcuts outside the editor
    useEffect(() => {
        function onKey(e: KeyboardEvent) {
            const target = e.target as HTMLElement
            const typing = target.closest('input, textarea, select, .cm-editor')
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
                e.preventDefault()
                setOverlay('palette')
            } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !target.closest('.cm-editor')) {
                e.preventDefault()
                run()
            } else if (e.key === '?' && !typing) {
                setOverlay('help')
            }
        }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
    }, [run])

    if (access.state === 'missing') {
        return <RoomMessage title="Room not found" detail="Check the room link, or ask the owner for an invite: locked rooms need one." />
    }
    if (doc.denied) {
        return <RoomMessage title="No access" detail="You are not a member of this room, or your session expired." />
    }

    const unread = bottomTab === 'chat' ? 0 : Math.max(0, chat.messages.length - seenMessages)

    const fileTree = (
        <FileTree
            doc={doc.doc}
            files={doc.files}
            entry={doc.meta.entry}
            activeId={activeId}
            peers={doc.peers.filter((p) => p.id !== userId)}
            readOnly={readOnly}
            roomName={room?.slug ?? ''}
            onOpen={openFile}
        />
    )

    const editorPane = (
        <section className="bg-surface h-full flex flex-col min-h-0">
            <div role="tablist" aria-label="Open files" className="h-10 shrink-0 border-b border-accent flex items-stretch overflow-x-auto">
                {tabs.map((f) => (
                    <div key={f.id} className={cn('flex items-center gap-1 px-3 text-sm border-r border-accent', f.id === activeId ? 'bg-panel' : 'text-muted')}>
                        <button role="tab" aria-selected={f.id === activeId} onClick={() => openFile(f.id)} className="whitespace-nowrap">
                            {f.name}
                        </button>
                        <span className="flex -space-x-1">
                            {doc.peers.filter((p) => p.id !== userId && p.fileId === f.id).slice(0, 3).map((p) => (
                                <Avatar key={p.id} name={p.name} color={p.color} size={12} />
                            ))}
                        </span>
                        {tabs.length > 1 && (
                            <button onClick={() => closeTab(f.id)} aria-label={`Close ${f.name}`} className="hover:text-white"><X size={12} /></button>
                        )}
                    </div>
                ))}
            </div>
            <div className="relative flex-1 min-h-0">
                <div ref={editorRef} className="absolute inset-0 overflow-auto" />
                {!doc.synced && (
                    <div className="absolute inset-0 flex items-center justify-center bg-surface/90 text-muted text-sm">
                        <img className="w-12 h-6 object-cover mr-2" src="/spinner.svg" alt="" />
                        Loading document…
                    </div>
                )}
            </div>
        </section>
    )

    const topTabs: { id: TopTab; label: ReactNode }[] = [
        ...(narrow ? [{ id: 'files' as const, label: 'Files' }] : []),
        { id: 'output', label: 'Output' },
        { id: 'runs', label: 'Runs' },
        ...(template ? [{ id: 'problem' as const, label: 'Problem' }] : []),
    ]
    const shownTop = topTabs.some((t) => t.id === topTab) ? topTab : 'output'

    const bottomTabs: { id: BottomTab; label: ReactNode }[] = [
        { id: 'chat', label: <>Chat{unread > 0 && <span className="ml-1 rounded-full bg-warning px-1.5 text-xs text-black">{unread}</span>}</> },
        { id: 'comments', label: `Comments${doc.comments.filter((c) => !c.resolved).length ? ` (${doc.comments.filter((c) => !c.resolved).length})` : ''}` },
        { id: 'history', label: 'History' },
        { id: 'members', label: 'Members' },
        { id: 'notes', label: 'Notes' },
    ]

    const sidePane = (
        <Group orientation="vertical" className="h-full">
            <Panel defaultSize="45" minSize="15">
                <div className="h-full bg-surface flex flex-col min-h-0">
                    <Tabs tabs={topTabs} value={shownTop} onChange={setTopTab} />
                    <div className="flex-1 min-h-0">
                        {shownTop === 'files' && fileTree}
                        {shownTop === 'output' && (
                            <OutputPanel
                                run={doc.run}
                                requestError={runner.error}
                                stdin={stdin}
                                args={args}
                                onStdin={setStdin}
                                onArgs={setArgs}
                                onFix={config.ai && !readOnly ? () => ask('fix') : null}
                            />
                        )}
                        {shownTop === 'runs' && <RunHistory roomId={roomId} refresh={doc.run.finishedAt} />}
                        {shownTop === 'problem' && <ProblemPanel template={template} canRun={!readOnly} running={running} onRunTests={runTests} />}
                    </div>
                </div>
            </Panel>
            <Separator className={`h-1 ${separatorClass}`} />
            <Panel defaultSize="55" minSize="15">
                <div className="h-full bg-surface flex flex-col min-h-0">
                    <Tabs tabs={bottomTabs} value={bottomTab} onChange={switchBottom} />
                    <div className="flex-1 min-h-0">
                        {bottomTab === 'chat' && userId && (
                            <RealtimeChat
                                chat={chat}
                                user={chatUser}
                                onLine={(line) => activeId && jump(activeId, line)}
                                {...(config.ai && !readOnly ? { ai: { ask, stop: assistant.stop, busy: assistant.busy, onApply: applySuggestion } } : {})}
                            />
                        )}
                        {bottomTab === 'comments' && (
                            <CommentsPanel
                                doc={doc.doc}
                                comments={doc.comments}
                                files={doc.files}
                                activeId={activeId}
                                cursor={() => view.getSelection()}
                                user={chatUser}
                                readOnly={readOnly}
                                onJump={jump}
                            />
                        )}
                        {bottomTab === 'history' && (
                            <HistoryPanel roomId={roomId} doc={doc.doc} readOnly={readOnly} onCheckpoint={doc.checkpoint} onVersionSaved={doc.onVersionSaved} />
                        )}
                        {bottomTab === 'members' && (
                            <MembersPanel
                                roomId={roomId}
                                members={members}
                                peers={doc.peers}
                                myId={userId}
                                myRole={myRole}
                                locked={room?.locked ?? false}
                                onChanged={membersChanged}
                            />
                        )}
                        {bottomTab === 'notes' && userId && roomId && <NotesPanel roomId={roomId} userId={userId} />}
                    </div>
                </div>
            </Panel>
        </Group>
    )

    return (
        <div className="h-screen bg-accent text-white flex flex-col">
            <EditorHeader
                roomName={room?.name ?? ''}
                slug={room?.slug ?? roomParam}
                role={myRole}
                status={doc.status}
                saveState={doc.saveState}
                readOnly={readOnly}
                running={running}
                language={doc.meta.language}
                runtimes={config.runtimes}
                peers={doc.peers}
                myId={userId}
                following={following}
                huddle={config.huddle ? huddle : null}
                onRename={() => setOverlay('rename-room')}
                onLanguage={(id) => switchLanguage(doc.doc, id)}
                onFollow={setFollowing}
                onSave={doc.save}
                onRun={run}
                onPalette={() => setOverlay('palette')}
                onHelp={() => setOverlay('help')}
                onSettings={() => setOverlay('settings')}
            />

            <main className="flex-1 min-h-0">
                {narrow ? (
                    <Group orientation="vertical" className="h-full">
                        <Panel defaultSize="55" minSize="25">{editorPane}</Panel>
                        <Separator className={`h-1 ${separatorClass}`} />
                        <Panel defaultSize="45" minSize="15">{sidePane}</Panel>
                    </Group>
                ) : (
                    <Group orientation="horizontal" className="h-full">
                        <Panel defaultSize="14" minSize="8">{fileTree}</Panel>
                        <Separator className={`w-1 ${separatorClass}`} />
                        <Panel defaultSize="56" minSize="25">{editorPane}</Panel>
                        <Separator className={`w-1 ${separatorClass}`} />
                        <Panel defaultSize="30" minSize="15">{sidePane}</Panel>
                    </Group>
                )}
            </main>

            {overlay === 'palette' && <CommandPalette commands={commands} onClose={() => setOverlay(null)} />}
            {overlay === 'help' && <HelpOverlay onClose={() => setOverlay(null)} />}
            {overlay === 'settings' && <SettingsModal onClose={() => setOverlay(null)} />}
            {overlay === 'rename-room' && room && (
                <PromptModal
                    title="Rename room"
                    label="Room name"
                    initial={room.name ?? ''}
                    validate={(v) => (v.trim() && v.trim().length <= 80 ? { ok: true, name: v.trim() } : { ok: false, error: 'Use 1 to 80 characters.' })}
                    onSubmit={async (name) => {
                        setOverlay(null)
                        const { error } = await supabase.rpc('set_room_settings', { p_room: room.room_id, p_name: name })
                        if (error) toast(error.message)
                        else setInfoVersion((v) => v + 1)
                    }}
                    onClose={() => setOverlay(null)}
                />
            )}
            {suggestion && (
                <DiffModal
                    title="Apply suggestion"
                    fileName={suggestion.fileName}
                    current={suggestion.current}
                    proposed={suggestion.proposed}
                    rightLabel="Suggestion"
                    applyLabel={`Apply to ${suggestion.fileName}`}
                    onApply={() => {
                        view.replaceAll(suggestion.proposed)
                        setSuggestion(null)
                    }}
                    onClose={() => setSuggestion(null)}
                />
            )}
        </div>
    )
}
