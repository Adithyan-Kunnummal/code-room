import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { AuthUser, VerifyToken } from './auth.ts'
import type { RoomRole, RoomSnapshot, RoomStore, RunRecord, VersionSnapshot } from './roomStore.ts'

export function createSupabase(url: string, secretKey: string): SupabaseClient {
    return createClient(url, secretKey, {
        auth: { persistSession: false, autoRefreshToken: false },
    })
}

export function createSupabaseVerifier(supabase: SupabaseClient): VerifyToken {
    return async (token) => {
        const { data, error } = await supabase.auth.getUser(token)
        if (error || !data.user) return null
        const meta = data.user.user_metadata ?? {}
        const { data: profile } = await supabase
            .from('profiles')
            .select('display_name')
            .eq('user_id', data.user.id)
            .maybeSingle()
        const name = String(
            profile?.display_name ?? (data.user.is_anonymous ? meta.name : meta.full_name ?? meta.name) ?? 'Guest'
        )
        const user: AuthUser = { id: data.user.id, name }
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
                .select('ydoc_state, file_content, file_name, language, template_id')
                .eq('room_id', roomId)
                .maybeSingle()
            if (error) throw error
            if (!data) return null
            return {
                state: data.ydoc_state ? fromBytea(data.ydoc_state) : null,
                text: data.file_content ?? '',
                fileName: data.file_name ?? '',
                language: data.language ?? 'javascript',
                templateId: data.template_id ?? null,
            }
        },

        async save(roomId, snapshot: RoomSnapshot) {
            const { error } = await supabase
                .from('rooms')
                .update({
                    ydoc_state: toBytea(snapshot.state),
                    file_content: snapshot.text,
                    file_name: snapshot.fileName,
                    language: snapshot.language,
                    updated_at: new Date().toISOString(),
                })
                .eq('room_id', roomId)
            if (error) throw error
        },

        async saveVersion(roomId, version: VersionSnapshot) {
            const { error } = await supabase.from('room_snapshots').insert({
                room_id: roomId,
                ydoc_state: toBytea(version.state),
                files: version.files,
                label: version.label,
                created_by: version.createdBy,
            })
            if (error) throw error
        },

        async insertRun(run: RunRecord) {
            const { data, error } = await supabase
                .from('runs')
                .insert({
                    room_id: run.roomId,
                    user_id: run.userId,
                    kind: run.kind,
                    language: run.language,
                    version: run.version,
                    files: run.files,
                    stdin: run.stdin,
                    stdout: run.stdout,
                    stderr: run.stderr,
                    exit_code: run.exitCode,
                    signal: run.signal,
                    duration_ms: run.durationMs,
                    summary: run.summary ?? null,
                })
                .select('id')
                .single()
            if (error) throw error
            return data.id as string
        },

        async insertAssistantMessage(msg) {
            const { error } = await supabase.from('chat_messages').insert({
                id: msg.id,
                room_id: msg.roomId,
                user_id: msg.userId,
                kind: 'assistant',
                content: msg.content,
            })
            if (error) throw error
        },
    }
}
