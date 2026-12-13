import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { UserAuth } from '../../context/AuthContext'
import { useToast } from '../../context/toastContext'
import { cn } from '../../lib/cn'
import { displayName } from '../../lib/names'
import type { ConnectionStatus, SaveState } from '../../hooks/useCollabEditor'

import {
    Copy,
    CopyCheck,
    Download,
    Link,
    Save,
    Play
} from 'lucide-react'

interface EditorHeaderProps {
    roomId: string
    status: ConnectionStatus
    saveState: SaveState
    readOnly: boolean
    isRunning: boolean
    onDownload: () => void
    onSave: () => void
    onRun: () => void
}

const STATUS_LABEL: Record<ConnectionStatus, string> = {
    connecting: 'Connecting…',
    connected: 'Connected',
    reconnecting: 'Reconnecting…',
    offline: 'Offline',
}

const SAVE_LABEL: Record<SaveState, string> = {
    saved: 'Saved',
    saving: 'Saving…',
    unsaved: 'Unsaved changes',
    error: 'Save failed – retry',
}

export default function EditorHeader({ roomId, status, saveState, readOnly, isRunning, onDownload, onSave, onRun }: EditorHeaderProps) {
    const { user } = UserAuth()
    const navigate = useNavigate()
    const toast = useToast()
    const [copied, setCopied] = useState<'id' | 'link' | null>(null)

    async function copy(kind: 'id' | 'link') {
        try {
            await navigator.clipboard.writeText(kind === 'id' ? roomId : window.location.href)
            setCopied(kind)
            setTimeout(() => setCopied(null), 1000)
        } catch {
            toast('Could not copy to the clipboard.')
        }
    }

    return (
        <header className="min-h-20 px-6 py-3 border-b border-accent bg-surface flex flex-wrap items-center justify-between gap-4">

            <div className="min-w-0">
                <h1 onClick={() => navigate('/')} className="text-xl font-bold cursor-pointer">
                    CodeRoom
                </h1>

                <div className="flex gap-2 items-center text-sm">
                    <p className="text-sm text-muted truncate">
                        Room ID: {roomId}
                    </p>
                    <button
                        className="hover:cursor-pointer"
                        onClick={() => copy('id')}
                        aria-label="Copy room ID"
                        title="Copy room ID"
                    >
                        {copied === 'id' ? <CopyCheck size={18} /> : <Copy size={18} className="text-muted" />}
                    </button>
                    <button
                        className="hover:cursor-pointer"
                        onClick={() => copy('link')}
                        aria-label="Copy invite link"
                        title="Copy invite link"
                    >
                        {copied === 'link' ? <CopyCheck size={18} /> : <Link size={18} className="text-muted" />}
                    </button>
                </div>

            </div>

            <div className="flex flex-wrap items-center gap-4">

                <div className="flex flex-col items-end text-xs">
                    <span className="flex items-center gap-1.5" aria-live="polite">
                        <span
                            className={cn(
                                'size-2 rounded-full',
                                status === 'connected' && 'bg-success',
                                (status === 'connecting' || status === 'reconnecting') && 'bg-warning',
                                status === 'offline' && 'bg-danger'
                            )}
                        />
                        {STATUS_LABEL[status]}
                    </span>
                    <span className={cn(saveState === 'error' ? 'text-danger' : 'text-muted')}>
                        {readOnly ? 'Read-only' : SAVE_LABEL[saveState]}
                    </span>
                </div>

                <div className="text-right">
                    <p className="text-sm text-muted">
                        Signed in as
                    </p>

                    <p className="font-semibold">
                        {displayName(user)}
                    </p>
                </div>

                <button
                    onClick={onDownload}
                    className="flex gap-2 items-center justify-center bg-accent px-3 py-2 rounded-lg hover:bg-accent-hover"
                >
                    <Download size={18} />
                    Download
                </button>

                <button
                    onClick={onSave}
                    disabled={readOnly || saveState === 'saving'}
                    title="Save (Ctrl+S)"
                    className="flex gap-1 items-center justify-center bg-accent px-3 py-2 rounded-lg hover:bg-accent-hover disabled:opacity-50"
                >
                    <Save size={18} />
                    {saveState === 'saving' ? "Saving..." : "Save"}
                </button>

                <button
                    onClick={onRun}
                    disabled={isRunning}
                    className="flex gap-1 items-center justify-center bg-accent px-3 py-2 rounded-lg hover:bg-accent-hover disabled:opacity-50"
                >
                    <Play size={18} />
                    {isRunning ? "Running..." : "Run"}
                </button>

            </div>

        </header>
    )
}
