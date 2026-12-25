import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Command, HelpCircle, Link, Mic, MicOff, Phone, PhoneOff, Play, Save, Settings, CopyCheck } from 'lucide-react'
import { useToast } from '../../context/toastContext'
import { cn } from '../../lib/cn'
import type { Role } from '../../lib/database.types'
import { LANGUAGES, type Runtime } from '../../lib/languages'
import type { ConnectionStatus, Peer, SaveState } from '../../hooks/useRoomDoc'
import { Avatar } from '../Modal'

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

export interface HuddleControls {
    joined: boolean
    joining: boolean
    muted: boolean
    participants: number
    speaking: Set<string>
    join: () => void
    leave: () => void
    toggleMute: () => void
}

interface EditorHeaderProps {
    roomName: string
    slug: string
    role: Role | null
    status: ConnectionStatus
    saveState: SaveState
    readOnly: boolean
    running: boolean
    language: string
    runtimes: Runtime[] | null
    peers: Peer[]
    myId: string
    following: string | null
    huddle: HuddleControls | null
    onRename: () => void
    onLanguage: (id: string) => void
    onFollow: (userId: string | null) => void
    onSave: () => void
    onRun: () => void
    onPalette: () => void
    onHelp: () => void
    onSettings: () => void
}

export default function EditorHeader(p: EditorHeaderProps) {
    const navigate = useNavigate()
    const toast = useToast()
    const [copied, setCopied] = useState(false)

    async function copyLink() {
        try {
            await navigator.clipboard.writeText(`${window.location.origin}/room/${p.slug}`)
            setCopied(true)
            setTimeout(() => setCopied(false), 1000)
        } catch {
            toast('Could not copy to the clipboard.')
        }
    }

    // Only languages installed in Piston; keep the current one listed even if the list failed to load.
    const options = p.runtimes ?? LANGUAGES.filter((l) => l.id === p.language)
    const button = 'flex gap-1 items-center justify-center bg-accent px-3 py-2 rounded-lg hover:bg-accent-hover disabled:opacity-50'
    const others = p.peers.filter((x) => x.id !== p.myId)

    return (
        <header className="px-4 py-2 border-b border-accent bg-surface flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex items-center gap-3">
                <h1 onClick={() => navigate('/')} className="text-xl font-bold cursor-pointer">CodeRoom</h1>
                <div className="min-w-0">
                    <button
                        onClick={p.onRename}
                        disabled={p.readOnly}
                        className="block max-w-64 truncate font-semibold hover:underline disabled:no-underline"
                        title={p.readOnly ? p.roomName : 'Rename room'}
                    >
                        {p.roomName || 'Untitled room'}
                    </button>
                    <div className="flex items-center gap-1 text-xs text-muted">
                        <span className="truncate">{p.slug}</span>
                        <button onClick={copyLink} aria-label="Copy room link" title="Copy room link" className="hover:text-white">
                            {copied ? <CopyCheck size={14} /> : <Link size={14} />}
                        </button>
                        {p.role && <span className="ml-1 rounded bg-accent px-1.5 capitalize text-white">{p.role}</span>}
                    </div>
                </div>
            </div>

            <div className="flex items-center -space-x-1" aria-label="People in the room">
                {others.map((x) => (
                    <button
                        key={x.id}
                        onClick={() => p.onFollow(p.following === x.id ? null : x.id)}
                        aria-pressed={p.following === x.id}
                        title={p.following === x.id ? `Stop following ${x.name}` : `Follow ${x.name}`}
                        className={cn('rounded-full', p.following === x.id && 'ring-2 ring-white z-10')}
                    >
                        <Avatar name={x.name} color={x.color} ring={p.huddle?.speaking.has(x.id) ? '#6eeb83' : undefined} />
                    </button>
                ))}
                {p.following && <span className="ml-3 text-xs text-warning">Following</span>}
            </div>

            <div className="flex flex-wrap items-center gap-2">
                <div className="flex flex-col items-end text-xs">
                    <span className="flex items-center gap-1.5" aria-live="polite">
                        <span
                            className={cn(
                                'size-2 rounded-full',
                                p.status === 'connected' && 'bg-success',
                                (p.status === 'connecting' || p.status === 'reconnecting') && 'bg-warning',
                                p.status === 'offline' && 'bg-danger'
                            )}
                        />
                        {STATUS_LABEL[p.status]}
                    </span>
                    <span className={cn(p.saveState === 'error' ? 'text-danger' : 'text-muted')}>
                        {p.readOnly ? 'Read-only' : SAVE_LABEL[p.saveState]}
                    </span>
                </div>

                <select
                    value={p.language}
                    disabled={p.readOnly}
                    onChange={(e) => p.onLanguage(e.target.value)}
                    aria-label="Language"
                    className="rounded-lg bg-accent px-2 py-2 text-sm disabled:opacity-60"
                >
                    {options.map((l) => (
                        <option key={l.id} value={l.id}>
                            {l.label}{'version' in l ? ` ${l.version}` : ''}
                        </option>
                    ))}
                </select>

                {p.huddle && (
                    p.huddle.joined ? (
                        <span className="flex items-center gap-1">
                            <button onClick={p.huddle.toggleMute} className={button} aria-label={p.huddle.muted ? 'Unmute' : 'Mute'}>
                                {p.huddle.muted ? <MicOff size={18} /> : <Mic size={18} />}
                            </button>
                            <button onClick={p.huddle.leave} className={cn(button, 'bg-danger/70')} aria-label="Leave huddle">
                                <PhoneOff size={18} /> {p.huddle.participants}
                            </button>
                        </span>
                    ) : (
                        <button onClick={p.huddle.join} disabled={p.huddle.joining} className={button} title="Start or join the voice huddle">
                            <Phone size={18} /> {p.huddle.joining ? 'Joining…' : 'Huddle'}
                        </button>
                    )
                )}

                <button onClick={p.onSave} disabled={p.readOnly || p.saveState === 'saving'} title="Save (Ctrl+S)" className={button}>
                    <Save size={18} />
                    {p.saveState === 'saving' ? 'Saving...' : 'Save'}
                </button>

                <button onClick={p.onRun} disabled={p.running || p.readOnly} title="Run (Ctrl+Enter)" className={button}>
                    <Play size={18} />
                    {p.running ? 'Running...' : 'Run'}
                </button>

                <button onClick={p.onPalette} aria-label="Command palette" title="Commands (Ctrl+K)" className="rounded p-2 hover:bg-accent"><Command size={18} /></button>
                <button onClick={p.onHelp} aria-label="Keyboard shortcuts" title="Shortcuts (?)" className="rounded p-2 hover:bg-accent"><HelpCircle size={18} /></button>
                <button onClick={p.onSettings} aria-label="Settings" title="Profile and editor settings" className="rounded p-2 hover:bg-accent"><Settings size={18} /></button>
            </div>
        </header>
    )
}
