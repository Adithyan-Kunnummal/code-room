// Hand-written to match supabase/migrations. Regenerate with:
//   npx supabase gen types typescript --local > client/src/lib/database.types.ts
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
    public: {
        Tables: {
            rooms: {
                Row: {
                    room_id: string
                    name: string | null
                    file_name: string
                    language: string
                    ydoc_state: string | null
                    file_content: string
                    owner_id: string | null
                    created_at: string
                    updated_at: string
                }
                Insert: {
                    room_id?: string
                    name?: string | null
                    file_name?: string
                    language?: string
                    ydoc_state?: string | null
                    file_content?: string
                    owner_id?: string | null
                    created_at?: string
                    updated_at?: string
                }
                Update: {
                    room_id?: string
                    name?: string | null
                    file_name?: string
                    language?: string
                    ydoc_state?: string | null
                    file_content?: string
                    owner_id?: string | null
                    created_at?: string
                    updated_at?: string
                }
                Relationships: []
            }
            room_members: {
                Row: {
                    room_id: string
                    user_id: string
                    role: 'owner' | 'editor' | 'viewer'
                    joined_at: string
                }
                Insert: {
                    room_id: string
                    user_id: string
                    role?: 'owner' | 'editor' | 'viewer'
                    joined_at?: string
                }
                Update: {
                    room_id?: string
                    user_id?: string
                    role?: 'owner' | 'editor' | 'viewer'
                    joined_at?: string
                }
                Relationships: [
                    {
                        foreignKeyName: 'room_members_room_id_fkey'
                        columns: ['room_id']
                        isOneToOne: false
                        referencedRelation: 'rooms'
                        referencedColumns: ['room_id']
                    },
                ]
            }
        }
        Views: { [_ in never]: never }
        Functions: {
            create_room: { Args: Record<PropertyKey, never>; Returns: string }
            join_room: { Args: { input_room_id: string }; Returns: boolean }
            is_room_member: { Args: { p_room_id: string; p_roles?: string[] }; Returns: boolean }
        }
        Enums: { [_ in never]: never }
        CompositeTypes: { [_ in never]: never }
    }
}
