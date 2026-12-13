import { useCallback, useEffect, useRef, useState } from 'react'
import type { Room } from 'livekit-client'
import { apiJson, errorMessage } from '../lib/api'

/** Voice huddle over LiveKit. `speaking` holds the user ids currently talking. */
export function useHuddle(roomId: string, onError: (message: string) => void) {
    const roomRef = useRef<Room | null>(null)
    const [joined, setJoined] = useState(false)
    const [joining, setJoining] = useState(false)
    const [muted, setMuted] = useState(false)
    const [speaking, setSpeaking] = useState<Set<string>>(new Set())
    const [participants, setParticipants] = useState(0)

    const leave = useCallback(() => {
        roomRef.current?.disconnect()
        roomRef.current = null
        setJoined(false)
        setSpeaking(new Set())
        setParticipants(0)
    }, [])

    const join = useCallback(async () => {
        if (roomRef.current) return
        setJoining(true)
        try {
            const [{ url, token }, lk] = await Promise.all([
                apiJson<{ url: string; token: string }>('/huddle/token', { method: 'POST', json: { roomId } }),
                import('livekit-client'),
            ])
            const room = new lk.Room({ adaptiveStream: true, dynacast: true })
            const count = () => setParticipants(room.remoteParticipants.size + 1)
            room
                .on(lk.RoomEvent.ActiveSpeakersChanged, (speakers) => setSpeaking(new Set(speakers.map((p) => p.identity))))
                .on(lk.RoomEvent.ParticipantConnected, count)
                .on(lk.RoomEvent.ParticipantDisconnected, count)
                .on(lk.RoomEvent.TrackSubscribed, (track) => {
                    if (track.kind === lk.Track.Kind.Audio) document.body.appendChild(track.attach())
                })
                .on(lk.RoomEvent.TrackUnsubscribed, (track) => track.detach().forEach((el) => el.remove()))
                .on(lk.RoomEvent.Disconnected, () => {
                    roomRef.current = null
                    setJoined(false)
                })
            await room.connect(url, token)
            await room.localParticipant.setMicrophoneEnabled(true)
            roomRef.current = room
            setMuted(false)
            setJoined(true)
            count()
        } catch (error) {
            onError(`Could not join the huddle: ${errorMessage(error)}`)
            leave()
        } finally {
            setJoining(false)
        }
    }, [roomId, onError, leave])

    const toggleMute = useCallback(async () => {
        const room = roomRef.current
        if (!room) return
        await room.localParticipant.setMicrophoneEnabled(muted)
        setMuted(!muted)
    }, [muted])

    useEffect(() => () => { roomRef.current?.disconnect() }, [])

    return { join, leave, toggleMute, joined, joining, muted, speaking, participants }
}
