import { createContext, useEffect, useState, useContext } from 'react'
import type { ReactNode } from 'react'
import type { Session, User } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import { randomGuestName } from '../lib/names'

type AuthContextType = {
    session: Session | null;
    user: User | null;
    handleLogin: () => Promise<void>;
    handleLogout: () => Promise<void>;
    loading: boolean;
    authError: string | null;
    clearAuthError: () => void;
};

type AuthContextProviderProps = {
    children: ReactNode
}

const AuthContext = createContext<AuthContextType | undefined>(undefined)

const FALLBACK_FLAG = 'coderoom:oauth-fallback'

function signInAnonymously() {
    // Set the name at creation so the session never exists without one.
    return supabase.auth.signInAnonymously({ options: { data: { name: randomGuestName() } } })
}

function signInWithGoogle() {
    return supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: window.location.href },
    })
}

/** Read and strip an OAuth error returned in the redirect URL. */
function takeRedirectError(): { code: string; description: string } | null {
    const url = new URL(window.location.href)
    const hash = new URLSearchParams(url.hash.slice(1))
    const code = url.searchParams.get('error_code') ?? hash.get('error_code')
    if (!code) return null
    const description = url.searchParams.get('error_description') ?? hash.get('error_description') ?? code
    for (const key of ['error', 'error_code', 'error_description']) url.searchParams.delete(key)
    window.history.replaceState(null, '', url.pathname + url.search)
    return { code, description }
}

export const AuthContextProvider = ({ children }: AuthContextProviderProps) => {
    const [session, setSession] = useState<Session | null>(null)
    const [loading, setLoading] = useState(true)
    const [authError, setAuthError] = useState<string | null>(null)

    // Check & set session if session already exists on first load.
    // Else, sign in anonymously
    useEffect(() => {
        let isMounted = true

        const checkSession = async () => {
            try {
                const redirectError = takeRedirectError()
                if (redirectError?.code === 'identity_already_exists' && !sessionStorage.getItem(FALLBACK_FLAG)) {
                    // This Google account already belongs to another user: sign in as that user instead.
                    sessionStorage.setItem(FALLBACK_FLAG, '1')
                    await signInWithGoogle()
                    return
                }
                sessionStorage.removeItem(FALLBACK_FLAG)
                if (redirectError && isMounted) setAuthError(redirectError.description)

                const { data: { session } } = await supabase.auth.getSession()

                if (session) {
                    if (session.user.is_anonymous && !session.user.user_metadata.name) {
                        // onAuthStateChange (USER_UPDATED) delivers the session with the name
                        await supabase.auth.updateUser({ data: { name: randomGuestName() } })
                    } else if (isMounted) {
                        setSession(session)
                    }
                } else {
                    const { data, error } = await signInAnonymously()

                    if (error) {
                        if (isMounted) setAuthError(`Guest sign-in failed: ${error.message}`)
                        return
                    }

                    if (isMounted) setSession(data.session)
                }
            } catch (error) {
                console.error("Failed to check/create session: ", error)
                if (isMounted) setAuthError('Could not start a session. Check your connection and reload.')
            } finally {
                if (isMounted) setLoading(false)
            }
        }

        checkSession()

        const {
            data: { subscription },
        } = supabase.auth.onAuthStateChange((_event, session) => {
            if (isMounted) setSession(session)
        })

        return () => {
            isMounted = false
            subscription.unsubscribe()
        }
    }, [])

    // LOGIN
    const handleLogin = async () => {
        setAuthError(null)
        setLoading(true)

        // Guests upgrade in place, keeping their user id (and so their rooms).
        const { error } = session?.user.is_anonymous
            ? await supabase.auth.linkIdentity({
                provider: 'google',
                options: { redirectTo: window.location.href },
            })
            : await signInWithGoogle()

        if (error) {
            // e.g. manual linking disabled: fall back to a normal sign-in
            const { error: fallbackError } = await signInWithGoogle()
            if (fallbackError) setAuthError(fallbackError.message)
        }

        setLoading(false)
    }

    // LOGOUT
    const handleLogout = async () => {
        setAuthError(null)
        setLoading(true)

        try {
            const { error } = await supabase.auth.signOut()
            if (error) {
                setAuthError(error.message)
                return
            }

            const { error: anonSignInError } = await signInAnonymously()
            if (anonSignInError) {
                setAuthError(`Guest sign-in failed: ${anonSignInError.message}`)
            }
        } finally {
            setLoading(false)
        }
    }

    return (
        <AuthContext.Provider
            value={{
                session,
                user: session?.user ?? null,
                handleLogin,
                handleLogout,
                loading,
                authError,
                clearAuthError: () => setAuthError(null),
            }}
        >
            {children}
        </AuthContext.Provider>
    )
}

export const UserAuth = () => {
    const context = useContext(AuthContext)

    if (context === undefined) {
        throw new Error("UserAuth must be used within an AuthContextProvider")
    }

    return context
}
