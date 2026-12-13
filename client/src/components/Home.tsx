import { useState, useEffect, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { Search, Settings, Trash2, LogOut, Users, Code2, History, Sparkles } from 'lucide-react'
import { UserAuth } from '../context/AuthContext'
import { useProfile } from '../context/ProfileContext'
import { useToast } from '../context/toastContext'
import { supabase } from '../lib/supabase'
import { LANGUAGES, languageInfo } from '../lib/languages'
import { colorFor } from '../hooks/useRoomDoc'
import { useServerConfig } from '../hooks/useServerConfig'
import type { Role } from '../lib/database.types'
import { Avatar } from './Modal'
import SettingsModal from './SettingsModal'

interface RoomCard {
    room_id: string
    slug: string
    name: string | null
    language: string
    updated_at: string
    template_id: string | null
    myRole: Role | undefined
    members: { user_id: string; name: string; avatar: string | null; color: string | null }[]
}

const DEMO_ROOM = 'demo-room'

export default function Home() {
    const [roomInput, setRoomInput] = useState('')
    const [rooms, setRooms] = useState<RoomCard[]>([])
    const [roomsVersion, setRoomsVersion] = useState(0)
    const [query, setQuery] = useState('')
    const [isJoining, setIsJoining] = useState(false)
    const [isCreating, setIsCreating] = useState(false)
    const [joinError, setJoinError] = useState('')
    const [newName, setNewName] = useState('')
    const [newLanguage, setNewLanguage] = useState('javascript')
    const [newTemplate, setNewTemplate] = useState('')
    const [settings, setSettings] = useState(false)

    const navigate = useNavigate()
    const toast = useToast()
    const { user, loading, handleLogin, handleLogout, authError, clearAuthError } = UserAuth()
    const { name: username, color } = useProfile()
    const ready = !loading && !!user
    const config = useServerConfig(ready)
    const template = config.templates.find((t) => t.id === newTemplate)

    async function joinRoom(input: string) {
        const value = input.trim()
        if (!value || isJoining || !ready) return
        setJoinError('')
        setIsJoining(true)
        try {
            const { data, error } = await supabase.rpc('join_room', { input_room_id: value })
            if (error) return toast(`Could not join room: ${error.message}`)
            if (!data) return setJoinError('No room found, or it is locked. Ask the owner for an invite link.')
            navigate(`/room/${value}`)
        } finally {
            setIsJoining(false)
        }
    }

    async function createRoom(e: React.FormEvent) {
        e.preventDefault()
        if (!ready || isCreating) return
        setIsCreating(true)
        const { data, error } = await supabase.rpc('create_room', {
            p_name: newName.trim() || null,
            p_language: template ? (template.languages.includes(newLanguage) ? newLanguage : template.languages[0]!) : newLanguage,
            p_template: newTemplate || null,
        })
        setIsCreating(false)
        if (error || !data?.[0]) return toast(`Could not create room: ${error?.message ?? 'no room returned'}`)
        navigate(`/room/${data[0].slug}`)
    }

    const userId = user?.id

    useEffect(() => {
        if (!userId) return
        let cancelled = false
        supabase
            .from('rooms')
            .select('room_id, slug, name, language, updated_at, template_id, room_members(user_id, role, profiles(display_name, avatar_url, color))')
            .order('updated_at', { ascending: false })
            .limit(100)
            .then(({ data, error }) => {
                if (cancelled) return
                if (error) return toast(`Could not load your rooms: ${error.message}`)
                setRooms(data.map((r) => ({
                    room_id: r.room_id, slug: r.slug, name: r.name, language: r.language, updated_at: r.updated_at, template_id: r.template_id,
                    myRole: r.room_members.find((m) => m.user_id === userId)?.role,
                    members: r.room_members.map((m) => ({
                        user_id: m.user_id, name: m.profiles?.display_name ?? '?', avatar: m.profiles?.avatar_url ?? null, color: m.profiles?.color ?? null,
                    })),
                })).filter((r) => r.myRole))
            })
        return () => { cancelled = true }
    }, [userId, toast, roomsVersion])

    const shown = useMemo(() => {
        const q = query.trim().toLowerCase()
        return q ? rooms.filter((r) => `${r.name ?? ''} ${r.slug} ${r.language}`.toLowerCase().includes(q)) : rooms
    }, [rooms, query])

    async function removeRoom(r: RoomCard) {
        const owner = r.myRole === 'owner'
        if (!window.confirm(owner ? `Delete "${r.name ?? r.slug}" for everyone? This cannot be undone.` : `Leave "${r.name ?? r.slug}"?`)) return
        const { error } = owner
            ? await supabase.rpc('delete_room', { p_room: r.room_id })
            : await supabase.rpc('remove_member', { p_room: r.room_id, p_user: userId! })
        if (error) toast(error.message)
        else setRoomsVersion((v) => v + 1)
    }

    const input = 'w-full bg-panel border border-accent rounded-xl px-4 py-3 outline-none placeholder:text-muted focus:border-muted'

    return (
        <div className="min-h-screen bg-panel text-white px-4 py-10">
            <div className="mx-auto max-w-5xl space-y-8">
                <header className="flex flex-wrap items-center justify-between gap-4">
                    <div>
                        <h1 className="text-4xl font-bold tracking-wide">CodeRoom</h1>
                        <p className="mt-1 text-muted">Code together in real time: shared editor, runs, chat and an AI pair programmer.</p>
                    </div>
                    <div className="flex items-center gap-3 bg-surface rounded-xl px-4 py-2 border border-accent">
                        {username ? <Avatar name={username} color={color ?? colorFor(userId ?? '')} url={user?.user_metadata?.avatar_url} /> : null}
                        <div className="min-w-0">
                            <p className="text-xs text-muted">Current user</p>
                            {!username ? (
                                <div className="h-[20px]"><img className="w-12 object-cover h-full" src="/spinner.svg" alt="loading" /></div>
                            ) : (
                                <p className="font-semibold truncate max-w-48">{username}</p>
                            )}
                        </div>
                        <button onClick={() => setSettings(true)} disabled={!ready} aria-label="Settings" className="rounded p-1 hover:bg-accent"><Settings size={18} /></button>
                        {user?.is_anonymous ? (
                            <button onClick={handleLogin} disabled={loading} className="bg-white text-surface px-3 py-1.5 rounded-lg font-medium hover:opacity-90 disabled:opacity-50">
                                Sign in with Google
                            </button>
                        ) : (
                            <button onClick={handleLogout} disabled={loading || !user} className="bg-white text-surface px-3 py-1.5 rounded-lg font-medium hover:opacity-90 disabled:opacity-50">
                                Sign out
                            </button>
                        )}
                    </div>
                </header>

                {authError && (
                    <div role="alert" className="flex items-start justify-between gap-2 rounded-lg border border-danger px-3 py-2 text-sm text-danger">
                        <span>{authError}</span>
                        <button onClick={clearAuthError} aria-label="Dismiss error" className="hover:text-white">×</button>
                    </div>
                )}

                <section className="grid gap-3 sm:grid-cols-4 text-sm">
                    {[
                        { icon: <Users size={18} />, title: 'Live together', text: 'Cursors, follow mode, comments and voice huddles.' },
                        { icon: <Code2 size={18} />, title: 'Run anything', text: 'Nine languages in a sandbox; everyone sees the same output.' },
                        { icon: <History size={18} />, title: 'Time travel', text: 'Versions, diffs, restore and session playback.' },
                        { icon: <Sparkles size={18} />, title: 'Interviews', text: 'Problem templates with hidden tests and private notes.' },
                    ].map((f) => (
                        <div key={f.title} className="rounded-xl bg-surface border border-accent p-4">
                            <p className="flex items-center gap-2 font-semibold">{f.icon}{f.title}</p>
                            <p className="mt-1 text-muted">{f.text}</p>
                        </div>
                    ))}
                </section>

                <div className="grid gap-6 md:grid-cols-2">
                    <form onSubmit={createRoom} className="bg-surface rounded-2xl p-6 border border-accent space-y-3">
                        <h2 className="text-lg font-semibold">New room</h2>
                        <input value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={80} placeholder="Room name (optional)" aria-label="Room name" className={input} />
                        <div className="flex gap-2">
                            <select value={newTemplate} onChange={(e) => setNewTemplate(e.target.value)} aria-label="Template" className={input}>
                                <option value="">Blank project</option>
                                {config.templates.map((t) => <option key={t.id} value={t.id}>Interview: {t.title} ({t.difficulty})</option>)}
                            </select>
                            <select value={newLanguage} onChange={(e) => setNewLanguage(e.target.value)} aria-label="Language" className={input}>
                                {(config.runtimes ?? LANGUAGES)
                                    .filter((l) => !template || template.languages.includes(l.id))
                                    .map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
                            </select>
                        </div>
                        {template && <p className="text-xs text-muted">{template.testCount} hidden tests. Candidates edit; interviewers watch, follow and keep private notes.</p>}
                        <button type="submit" disabled={isCreating || !ready} className="w-full bg-accent py-3 rounded-xl font-semibold hover:bg-accent-hover disabled:opacity-50">
                            {isCreating ? 'Creating...' : 'Create New Room'}
                        </button>
                    </form>

                    <div className="bg-surface rounded-2xl p-6 border border-accent space-y-3">
                        <h2 className="text-lg font-semibold">Join a room</h2>
                        <input
                            value={roomInput}
                            onChange={(e) => { setRoomInput(e.target.value); setJoinError('') }}
                            onKeyDown={(e) => { if (e.key === 'Enter') joinRoom(roomInput) }}
                            placeholder="brave-otter-42 or a room ID"
                            aria-label="Room ID"
                            aria-invalid={!!joinError}
                            className={input}
                        />
                        {joinError && <p className="text-sm text-danger">{joinError}</p>}
                        <button onClick={() => joinRoom(roomInput)} disabled={isJoining || !ready} className="w-full bg-accent py-3 rounded-xl font-semibold hover:bg-accent-hover disabled:opacity-50">
                            {isJoining ? 'Joining...' : 'Join Room'}
                        </button>
                        <button onClick={() => joinRoom(DEMO_ROOM)} disabled={isJoining || !ready} className="w-full border border-muted text-muted py-3 rounded-xl font-semibold hover:bg-accent hover:text-white disabled:opacity-50">
                            Try a demo room
                        </button>
                    </div>
                </div>

                {rooms.length > 0 && (
                    <section className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <h2 className="text-lg font-semibold">Your rooms</h2>
                            <label className="flex items-center gap-2 rounded-xl bg-surface border border-accent px-3 py-2">
                                <Search size={16} className="text-muted" />
                                <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search" aria-label="Search rooms" className="bg-transparent outline-none text-sm" />
                            </label>
                        </div>
                        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                            {shown.map((r) => (
                                <li key={r.room_id} className="group relative rounded-xl bg-surface border border-accent hover:border-muted">
                                    <button onClick={() => navigate(`/room/${r.slug}`)} className="w-full p-4 text-left">
                                        <p className="font-semibold truncate pr-8">{r.name ?? r.slug}</p>
                                        <p className="text-xs text-muted">
                                            {languageInfo(r.language).label}{r.template_id ? ' · interview' : ''} · {r.myRole} · edited {new Date(r.updated_at).toLocaleDateString()}
                                        </p>
                                        <div className="mt-3 flex -space-x-1">
                                            {r.members.slice(0, 6).map((m) => <Avatar key={m.user_id} name={m.name} color={m.color ?? colorFor(m.user_id)} url={m.avatar} size={24} />)}
                                            {r.members.length > 6 && <span className="pl-2 text-xs text-muted">+{r.members.length - 6}</span>}
                                        </div>
                                    </button>
                                    <button
                                        onClick={() => removeRoom(r)}
                                        aria-label={r.myRole === 'owner' ? `Delete ${r.name ?? r.slug}` : `Leave ${r.name ?? r.slug}`}
                                        title={r.myRole === 'owner' ? 'Delete room' : 'Leave room'}
                                        className="absolute right-2 top-2 rounded p-1 text-muted opacity-0 group-hover:opacity-100 focus:opacity-100 hover:bg-accent hover:text-white"
                                    >
                                        {r.myRole === 'owner' ? <Trash2 size={16} /> : <LogOut size={16} />}
                                    </button>
                                </li>
                            ))}
                        </ul>
                        {shown.length === 0 && <p className="text-sm text-muted">No rooms match “{query}”.</p>}
                    </section>
                )}
            </div>
            {settings && <SettingsModal onClose={() => setSettings(false)} />}
        </div>
    )
}
