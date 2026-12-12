import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Group, Panel, Separator } from 'react-resizable-panels'
import { Pencil } from 'lucide-react'

import { UserAuth } from '../../context/AuthContext'
import { useToast } from '../../context/toastContext'
import { supabase } from '../../lib/supabase'
import { displayName } from '../../lib/names'
import { isRoomId } from '../../lib/roomId'
import { downloadName, FILE_EXTENSION } from '../../lib/fileName'
import { useCollabEditor } from '../../hooks/useCollabEditor'
import { useCodeRunner } from '../../hooks/useCodeRunner'
import { useMediaQuery } from '../../hooks/useMediaQuery'

import EditorHeader from './EditorHeader'
import EditorFooter from './EditorFooter'
import OutputPanel from './OutputPanel'
import RenameFileModal from './RenameFileModal'
import { RealtimeChat } from '../chat/RealtimeChat'

type RoomAccess = 'checking' | 'ok' | 'missing'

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

const separatorClass = 'bg-accent data-[separator=hover]:bg-muted data-[separator=active]:bg-muted'

export default function Editor({ roomId }: { roomId: string }) {
    const { user, loading } = UserAuth()
    const toast = useToast()
    const validId = isRoomId(roomId)

    const [access, setAccess] = useState<RoomAccess>('checking')
    const [storedFileName, setStoredFileName] = useState('')
    const [showRenameModal, setShowRenameModal] = useState(false)

    const userId = user?.id
    const userName = displayName(user)
    const identity = useMemo(() => (userId ? { id: userId, name: userName } : null), [userId, userName])

    // Visiting /room/:id directly (shared link, refresh) must record membership too.
    useEffect(() => {
        if (loading || !userId || !validId) return
        let cancelled = false

        async function join() {
            const { data, error } = await supabase.rpc('join_room', { input_room_id: roomId })
            if (cancelled) return
            if (error) {
                toast(`Could not join room: ${error.message}`)
                setAccess('missing')
                return
            }
            if (!data) {
                setAccess('missing')
                return
            }
            setAccess('ok')

            // Show the file name before the collab doc syncs
            const { data: room } = await supabase.from('rooms').select('file_name').eq('room_id', roomId).single()
            if (!cancelled && room) setStoredFileName(room.file_name)
        }

        join()
        return () => { cancelled = true }
    }, [roomId, userId, loading, validId, toast])

    const { parentRef, ...collab } = useCollabEditor({ roomId, user: identity, enabled: access === 'ok' })
    const runner = useCodeRunner()
    const narrow = useMediaQuery('(max-width: 899px)')

    const fileName = collab.fileName || storedFileName

    useEffect(() => {
        if (collab.saveState === 'error') toast('Saving failed. Your changes are kept on the server; press Save to retry.')
    }, [collab.saveState, toast])

    if (!validId || access === 'missing') {
        return <RoomMessage title="Room not found" detail="Check the room ID or ask for a new invite link." />
    }
    if (collab.denied) {
        return <RoomMessage title="No access" detail="You are not a member of this room, or your session expired." />
    }

    function handleDownloadFile() {
        const data = collab.getText()
        const blob = new Blob([data], { type: 'text/plain' })
        const url = URL.createObjectURL(blob)
        const link = document.createElement('a')

        link.href = url
        link.download = downloadName(fileName)
        link.click()

        URL.revokeObjectURL(url)
    }

    function handleRename(name: string) {
        collab.rename(name)
        setShowRenameModal(false)
    }

    const editorPane = (
        <section className="bg-surface h-full flex flex-col min-h-0">
            <div className="h-10 shrink-0 px-4 border-b border-accent flex items-center bg-surface">
                <div className="flex gap-2 items-center">
                    <span className="text-muted">
                        {fileName ? `${fileName}${FILE_EXTENSION}` : ''}
                    </span>
                    <button
                        onClick={() => setShowRenameModal(true)}
                        disabled={collab.readOnly || !collab.synced}
                        aria-label="Rename file"
                        title="Rename file"
                        className="hover:cursor-pointer disabled:opacity-40">
                        <Pencil size={18} className="text-muted" />
                    </button>
                </div>
            </div>

            <div className="relative flex-1 min-h-0">
                <div ref={parentRef} className="absolute inset-0 overflow-auto" />
                {!collab.synced && (
                    <div className="absolute inset-0 flex items-center justify-center bg-surface/90 text-muted text-sm">
                        <img className="w-12 h-6 object-cover mr-2" src="/spinner.svg" alt="" />
                        Loading document…
                    </div>
                )}
            </div>
        </section>
    )

    const sidePane = (
        <Group orientation={narrow ? 'horizontal' : 'vertical'} className="h-full">
            <Panel defaultSize="50" minSize="15">
                <OutputPanel outcome={runner.outcome} isRunning={runner.isRunning} onClear={runner.clear} />
            </Panel>
            <Separator className={narrow ? `w-1 ${separatorClass}` : `h-1 ${separatorClass}`} />
            <Panel defaultSize="50" minSize="15">
                <div className="h-full bg-surface flex flex-col min-h-0">
                    <div className="h-10 shrink-0 border-b border-accent flex items-center px-4">
                        Chat
                    </div>
                    <div className="flex-1 min-h-0">
                        {identity && <RealtimeChat roomName={roomId} user={identity} />}
                    </div>
                </div>
            </Panel>
        </Group>
    )

    return (
        <div className="h-screen bg-accent text-white flex flex-col">

            <EditorHeader
                roomId={roomId}
                status={collab.status}
                saveState={collab.saveState}
                readOnly={collab.readOnly}
                isRunning={runner.isRunning}
                onDownload={handleDownloadFile}
                onSave={collab.save}
                onRun={() => runner.run(collab.getText())} />

            <main className="flex-1 min-h-0">
                <Group orientation={narrow ? 'vertical' : 'horizontal'} className="h-full">
                    <Panel defaultSize={narrow ? '60' : '70'} minSize="25">
                        {editorPane}
                    </Panel>
                    <Separator className={narrow ? `h-1 ${separatorClass}` : `w-1 ${separatorClass}`} />
                    <Panel defaultSize={narrow ? '40' : '30'} minSize="15">
                        {sidePane}
                    </Panel>
                </Group>
            </main>

            {showRenameModal && (
                <RenameFileModal
                    currentName={fileName}
                    onSave={handleRename}
                    onClose={() => setShowRenameModal(false)}
                />
            )}

            <EditorFooter users={collab.users} />

        </div>
    )
}
