import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { AuthUser, VerifyToken } from './auth.ts'
import type { RoomRole, RoomSnapshot, RoomStore } from './roomStore.ts'

export function createSupabase(url: string, secretKey: string): SupabaseClient {
    return createClient(url, secretKey, {
        auth: { persistSession: false, autoRefreshToken: false },
    })
}

export function createSupabaseVerifier(supabase: SupabaseClient): VerifyToken {
    return async (token) => {
        const { data, error } = await supabase.auth.getUser(token)
        if (error || !data.user) return null
        const user: AuthUser = { id: data.user.id }
        return user
    }
}

// PostgREST returns bytea as a "\x<hex>" string and accepts the same format.
const toBytea = (bytes: Uint8Array) => '\\x' + Buffer.from(bytes).toString('hex')
const fromBytea = (value: string) => new Uint8Array(Buffer.from(value.replace(/^\\x/, ''), 'hex'))

export function createSupabaseRoomStore(supabase: SupabaseClient): RoomStore {
    return {
        async getRole(roomId, userId) {
            const { data, error } = await supabase
                .from('room_members')
                .select('role')
                .eq('room_id', roomId)
                .eq('user_id', userId)
                .maybeSingle()
            if (error) throw error
            return (data?.role as RoomRole | undefined) ?? null
        },

        async load(roomId) {
            const { data, error } = await supabase
                .from('rooms')
                .select('ydoc_state, file_content, file_name')
                .eq('room_id', roomId)
                .maybeSingle()
            if (error) throw error
            if (!data) return null
            return {
                state: data.ydoc_state ? fromBytea(data.ydoc_state) : null,
                text: data.file_content ?? '',
                fileName: data.file_name ?? '',
            }
        },

        async save(roomId, snapshot: RoomSnapshot) {
            const { error } = await supabase
                .from('rooms')
                .update({
                    ydoc_state: toBytea(snapshot.state),
                    file_content: snapshot.text,
                    file_name: snapshot.fileName,
                    updated_at: new Date().toISOString(),
                })
                .eq('room_id', roomId)
            if (error) throw error
        },
    }
}
