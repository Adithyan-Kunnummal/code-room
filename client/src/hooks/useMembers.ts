import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import type { Role } from '../lib/database.types'

export interface Member {
    userId: string
    role: Role
    lastSeenAt: string
    name: string
    avatarUrl: string | null
    color: string | null
}

export function useMembers(roomId: string | null, enabled: boolean) {
    const [members, setMembers] = useState<Member[]>([])
    const [version, setVersion] = useState(0)

    useEffect(() => {
        if (!roomId || !enabled) return
        let cancelled = false
        supabase
            .from('room_members')
            .select('user_id, role, last_seen_at, profiles(display_name, avatar_url, color)')
            .eq('room_id', roomId)
            .order('joined_at')
            .then(({ data }) => {
                if (cancelled || !data) return
                setMembers(data.map((m) => ({
                    userId: m.user_id,
                    role: m.role,
                    lastSeenAt: m.last_seen_at,
                    name: m.profiles?.display_name ?? 'Unknown',
                    avatarUrl: m.profiles?.avatar_url ?? null,
                    color: m.profiles?.color ?? null,
                })))
            })
        return () => { cancelled = true }
    }, [roomId, enabled, version])

    const reload = useCallback(() => setVersion((v) => v + 1), [])

    return { members, reload }
}
