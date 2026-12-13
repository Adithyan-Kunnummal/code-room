import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { UserAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'

/** /invite/:token — accept an invite link, then open the room. */
export default function InvitePage() {
    const { token = '' } = useParams()
    const { user, loading } = UserAuth()
    const navigate = useNavigate()
    const [error, setError] = useState<string | null>(null)
    const userId = user?.id

    useEffect(() => {
        if (loading || !userId) return
        let cancelled = false
        supabase.rpc('accept_invite', { p_token: token }).then(({ data, error }) => {
            if (cancelled) return
            if (error) setError(error.message)
            else if (!data) setError('This invite link is invalid, expired or revoked.')
            else navigate(`/room/${data}`, { replace: true })
        })
        return () => { cancelled = true }
    }, [token, userId, loading, navigate])

    return (
        <div className="min-h-screen bg-panel text-white flex items-center justify-center px-4">
            <div className="max-w-md w-full bg-surface rounded-2xl p-8 border border-accent text-center">
                <h1 className="text-2xl font-bold">{error ? 'Invite not accepted' : 'Joining room…'}</h1>
                {error && <p className="mt-2 text-muted">{error}</p>}
                <Link to="/" className="mt-6 inline-block bg-accent hover:bg-accent-hover px-4 py-2 rounded-lg">Back to home</Link>
            </div>
        </div>
    )
}
