// Hand-written to match supabase/migrations. Regenerate with:
//   npx supabase gen types typescript --local > client/src/lib/database.types.ts
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Role = 'owner' | 'editor' | 'viewer'

type Rel<Name extends string, Col extends string, Ref extends string, RefCol extends string> = {
    foreignKeyName: Name
    columns: [Col]
    isOneToOne: false
    referencedRelation: Ref
    referencedColumns: [RefCol]
}

type Table<Row, Required extends keyof Row, Relationships extends unknown[] = []> = {
    Row: Row
    Insert: Partial<Row> & Pick<Row, Required>
    Update: Partial<Row>
    Relationships: Relationships
}

export type RoomRow = {
    room_id: string
    slug: string
    name: string | null
    file_name: string
    language: string
    locked: boolean
    template_id: string | null
    ydoc_state: string | null
    file_content: string
    owner_id: string | null
    created_at: string
    updated_at: string
}

export type ProfileRow = {
    user_id: string
    display_name: string
    avatar_url: string | null
    color: string | null
    prefs: Json
    updated_at: string
}

export type MemberRow = {
    room_id: string
    user_id: string
    role: Role
    joined_at: string
    last_seen_at: string
}

export type InviteRow = {
    token: string
    room_id: string
    role: 'editor' | 'viewer'
    created_by: string | null
    expires_at: string | null
    revoked: boolean
    created_at: string
}

export type ChatRow = {
    id: string
    room_id: string
    user_id: string
    kind: 'user' | 'assistant'
    content: string
    created_at: string
}

export type RunRow = {
    id: string
    room_id: string
    user_id: string | null
    kind: 'run' | 'tests'
    language: string
    version: string
    files: Json
    stdin: string
    stdout: string
    stderr: string
    exit_code: number | null
    signal: string | null
    duration_ms: number
    summary: Json | null
    created_at: string
}

export type SnapshotRow = {
    id: string
    room_id: string
    ydoc_state: string
    files: Json
    label: string | null
    created_by: string | null
    created_at: string
}

export type NoteRow = {
    room_id: string
    user_id: string
    content: string
    updated_at: string
}

export type Database = {
    public: {
        Tables: {
            rooms: Table<RoomRow, never>
            profiles: Table<ProfileRow, 'user_id'>
            room_members: Table<MemberRow, 'room_id' | 'user_id', [
                Rel<'room_members_room_id_fkey', 'room_id', 'rooms', 'room_id'>,
                Rel<'room_members_user_profile_fkey', 'user_id', 'profiles', 'user_id'>,
            ]>
            room_invites: Table<InviteRow, 'room_id' | 'role'>
            chat_messages: Table<ChatRow, 'room_id' | 'content', [
                Rel<'chat_messages_user_id_fkey', 'user_id', 'profiles', 'user_id'>,
            ]>
            runs: Table<RunRow, 'room_id' | 'language' | 'version' | 'files', [
                Rel<'runs_user_id_fkey', 'user_id', 'profiles', 'user_id'>,
            ]>
            room_snapshots: Table<SnapshotRow, 'room_id' | 'ydoc_state' | 'files', [
                Rel<'room_snapshots_created_by_fkey', 'created_by', 'profiles', 'user_id'>,
            ]>
            room_notes: Table<NoteRow, 'room_id'>
        }
        Views: { [_ in never]: never }
        Functions: {
            create_room: {
                Args: { p_name?: string | null; p_language?: string; p_template?: string | null }
                Returns: { room_id: string; slug: string }[]
            }
            join_room: { Args: { input_room_id: string }; Returns: string | null }
            is_room_member: { Args: { p_room_id: string; p_roles?: string[] }; Returns: boolean }
            set_room_settings: { Args: { p_room: string; p_name?: string | null; p_locked?: boolean | null }; Returns: undefined }
            set_member_role: { Args: { p_room: string; p_user: string; p_role: Role }; Returns: undefined }
            remove_member: { Args: { p_room: string; p_user: string }; Returns: undefined }
            delete_room: { Args: { p_room: string }; Returns: undefined }
            create_invite: { Args: { p_room: string; p_role: 'editor' | 'viewer'; p_expires_hours?: number }; Returns: string }
            revoke_invites: { Args: { p_room: string }; Returns: undefined }
            accept_invite: { Args: { p_token: string }; Returns: string | null }
        }
        Enums: { [_ in never]: never }
        CompositeTypes: { [_ in never]: never }
    }
}
