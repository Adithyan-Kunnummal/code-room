import { useState, useEffect } from 'react'
import { useNavigate } from "react-router-dom"
import { UserAuth } from '../context/AuthContext'
import { useToast } from '../context/toastContext'
import { supabase } from "../lib/supabase"
import { displayName } from '../lib/names'
import { isRoomId } from '../lib/roomId'

export default function Home() {
    const [roomId, setRoomId] = useState('')
    const [prevRooms, setPrevRooms] = useState<string[]>([])
    const [isJoining, setIsJoining] = useState(false)
    const [isCreating, setIsCreating] = useState(false)
    const [joinError, setJoinError] = useState('')

    const navigate = useNavigate()
    const toast = useToast()

    const { user, loading, handleLogin, handleLogout, authError, clearAuthError } = UserAuth()
    const username = displayName(user)
    const ready = !loading && !!user

    async function joinRoom(idToJoin: string) {
        const trimmedId = idToJoin.trim()
        if (!trimmedId || isJoining || !ready) return

        if (!isRoomId(trimmedId)) {
            setJoinError('That is not a valid room ID.')
            return
        }

        setJoinError('')
        setIsJoining(true)

        try {
            const { data, error } = await supabase
                .rpc('join_room', { input_room_id: trimmedId })

            if (error) {
                toast(`Could not join room: ${error.message}`)
                return
            }
            if (!data) {
                setJoinError('No room found with that ID.')
                return
            }

            navigate(`/room/${trimmedId}`)
        } finally {
            setIsJoining(false)
        }
    }

    async function createRoom() {
        if (!ready || isCreating) return
        setIsCreating(true)
        const { data: id, error } = await supabase.rpc('create_room')
        setIsCreating(false)

        if (error) {
            toast(`Could not create room: ${error.message}`)
            return
        }

        navigate(`/room/${id}`)
    }

    const userId = user?.id

    useEffect(() => {
        if (!userId) return
        let cancelled = false

        async function loadRooms() {
            const { data, error } = await supabase
                .from('rooms')
                .select('room_id')
                .order('updated_at', { ascending: false })

            if (cancelled) return
            if (error) {
                toast(`Could not load your rooms: ${error.message}`)
                return
            }
            setPrevRooms(data.map((obj) => obj.room_id))
        }

        loadRooms()
        return () => { cancelled = true }
    }, [userId, toast])

    function handleRoomIdKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
        if (e.key === 'Enter') joinRoom(roomId)
    }

    return (
        <div className="min-h-screen bg-panel text-white flex items-center justify-center px-4">

            <div className="w-full max-w-md bg-surface rounded-2xl p-8 shadow-xl border border-accent">

                <div className="text-center mb-8">
                    <h1 className="text-4xl font-bold tracking-wide">
                        CodeRoom
                    </h1>

                    <p className="mt-2 text-muted">
                        Real-time collaborative coding
                    </p>
                </div>

                <div className="bg-accent rounded-xl p-4 mb-6 flex items-center justify-between gap-4">

                    <div className="min-w-0">
                        <p className="text-sm text-muted">
                            Current user
                        </p>

                        {!username ? (
                            <div className="h-[20px]">
                                <img className="w-12 object-cover h-full" src="/spinner.svg" alt="loading" />
                            </div>
                        ) : (
                            <p className="font-semibold truncate">
                                {username}
                            </p>
                        )}
                    </div>

                    {user?.is_anonymous ? (
                        <button
                            onClick={handleLogin}
                            disabled={loading}
                            className="bg-white text-surface px-4 py-2 rounded-lg font-medium hover:opacity-90 transition disabled:opacity-50 shrink-0"
                        >
                            Sign in with Google
                        </button>
                    ) : (
                        <button
                            onClick={handleLogout}
                            disabled={loading || !user}
                            className="bg-white text-surface px-4 py-2 rounded-lg font-medium hover:opacity-90 transition disabled:opacity-50 shrink-0"
                        >
                            Sign out
                        </button>
                    )}

                </div>

                {authError && (
                    <div role="alert" className="mb-4 flex items-start justify-between gap-2 rounded-lg border border-danger px-3 py-2 text-sm text-danger">
                        <span>{authError}</span>
                        <button onClick={clearAuthError} aria-label="Dismiss error" className="hover:text-white">×</button>
                    </div>
                )}

                <div className="space-y-4">

                    <div>
                        <input
                            value={roomId}
                            onChange={(e) => { setRoomId(e.target.value); setJoinError('') }}
                            onKeyDown={handleRoomIdKeyDown}
                            placeholder="Enter room ID"
                            aria-label="Room ID"
                            aria-invalid={!!joinError}
                            className="w-full bg-panel border border-accent rounded-xl px-4 py-3 outline-none placeholder:text-muted focus:border-muted"
                        />
                        {joinError && <p className="mt-2 text-sm text-danger">{joinError}</p>}
                    </div>

                    <button
                        onClick={() => joinRoom(roomId)}
                        disabled={isJoining || !ready}
                        className="w-full bg-accent py-3 rounded-xl font-semibold hover:bg-accent-hover transition disabled:opacity-50"
                    >
                        {isJoining ? "Joining..." : "Join Room"}
                    </button>

                    {prevRooms.length > 0 && (
                        <div className="flex flex-col gap-3">
                            <div className="flex items-center gap-3 text-muted">
                                <div className="h-px bg-accent flex-1" />
                                OR
                                <div className="h-px bg-accent flex-1" />
                            </div>

                            <select
                                onChange={(e) => joinRoom(e.target.value)}
                                defaultValue="selectHeading"
                                aria-label="Join previous room"
                                className="w-full appearance-none bg-accent px-4 py-3 rounded-xl cursor-pointer outline-none transition-all hover:bg-accent-hover text-center font-semibold"
                            >
                                <option value="selectHeading" disabled>Join Previous Room</option>
                                {prevRooms.map((id) => (
                                    <option value={id} key={id}>{id}</option>
                                ))}
                            </select>
                        </div>
                    )}

                    <div className="flex items-center gap-3 text-muted">
                        <div className="h-px bg-accent flex-1" />
                        OR
                        <div className="h-px bg-accent flex-1" />
                    </div>

                    <button
                        onClick={createRoom}
                        disabled={isCreating || !ready}
                        className="w-full border border-muted text-muted py-3 rounded-xl font-semibold hover:bg-accent hover:text-white transition disabled:opacity-50"
                    >
                        {isCreating ? "Creating..." : "Create New Room"}
                    </button>

                </div>

            </div>

        </div>
    )
}
