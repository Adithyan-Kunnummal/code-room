import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { supabase } from '../lib/supabase'
import { displayName } from '../lib/names'
import type { Json, ProfileRow } from '../lib/database.types'
import { UserAuth } from './AuthContext'

export interface Prefs {
    custom_name?: boolean
    theme?: 'dark' | 'light'
    fontSize?: number
}

interface ProfileContextType {
    profile: ProfileRow | null
    name: string
    color: string | null
    prefs: Prefs
    update: (fields: { display_name?: string; color?: string | null; prefs?: Prefs }) => Promise<string | null>
}

const ProfileContext = createContext<ProfileContextType | undefined>(undefined)

export function ProfileProvider({ children }: { children: ReactNode }) {
    const { user } = UserAuth()
    const [profile, setProfile] = useState<ProfileRow | null>(null)
    const userId = user?.id
    const metaName = displayName(user)

    useEffect(() => {
        if (!userId) return
        let cancelled = false
        supabase
            .from('profiles')
            .select('*')
            .eq('user_id', userId)
            .maybeSingle()
            .then(({ data }) => {
                if (!cancelled) setProfile(data)
            })
        return () => { cancelled = true }
    }, [userId, metaName])

    const prefs = useMemo(() => (profile?.prefs ?? {}) as Prefs, [profile])

    const update: ProfileContextType['update'] = async (fields) => {
            if (!userId) return 'Not signed in.'
            const next = {
                ...(fields.display_name !== undefined ? { display_name: fields.display_name } : {}),
                ...(fields.color !== undefined ? { color: fields.color } : {}),
                ...(fields.prefs ? { prefs: { ...prefs, ...fields.prefs } as Json } : {}),
                updated_at: new Date().toISOString(),
            }
            const { data, error } = await supabase.from('profiles').update(next).eq('user_id', userId).select('*').single()
            if (error) return error.message
            setProfile(data)
            return null
    }

    const ownProfile = profile?.user_id === userId ? profile : null
    const value = {
            profile: ownProfile,
            name: ownProfile?.display_name ?? metaName,
            color: ownProfile?.color ?? null,
            prefs: ownProfile ? prefs : {},
            update,
        }

    return <ProfileContext.Provider value={value}>{children}</ProfileContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useProfile(): ProfileContextType {
    const context = useContext(ProfileContext)
    if (!context) throw new Error('useProfile must be used within a ProfileProvider')
    return context
}
