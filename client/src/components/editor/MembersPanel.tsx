import { useState } from 'react'
import { Lock, LockOpen, Link2, Copy, UserMinus } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import type { Role } from '../../lib/database.types'
import type { Member } from '../../hooks/useMembers'
import { colorFor, type Peer } from '../../hooks/useRoomDoc'
import { useToast } from '../../context/toastContext'
import { Avatar } from '../Modal'

export default function MembersPanel({ roomId, members, peers, myId, myRole, locked, onChanged }: {
    roomId: string
    members: Member[]
    peers: Peer[]
    myId: string
    myRole: Role | null
    locked: boolean
    /** Reload members and tell the server to re-check everyone's role. */
    onChanged: () => void
}) {
    const toast = useToast()
    const [inviteRole, setInviteRole] = useState<'editor' | 'viewer'>('editor')
    const [expiry, setExpiry] = useState(168)
    const [invite, setInvite] = useState<string | null>(null)
    const owner = myRole === 'owner'
    const online = new Set(peers.map((p) => p.id))

    async function call(fn: () => PromiseLike<{ error: { message: string } | null }>, done?: string) {
        const { error } = await fn()
        if (error) toast(error.message)
        else {
            if (done) toast(done, 'success')
            onChanged()
        }
    }

    async function createInvite() {
        const { data, error } = await supabase.rpc('create_invite', { p_room: roomId, p_role: inviteRole, p_expires_hours: expiry })
        if (error) return toast(error.message)
        setInvite(`${window.location.origin}/invite/${data}`)
    }

    async function copyInvite() {
        if (!invite) return
        try {
            await navigator.clipboard.writeText(invite)
            toast('Invite link copied.', 'success')
        } catch {
            toast('Could not copy to the clipboard.')
        }
    }

    return (
        <div className="scroll-themed h-full overflow-auto text-sm">
            {owner && (
                <div className="border-b border-accent p-3 space-y-2">
                    <button
                        onClick={() => call(() => supabase.rpc('set_room_settings', { p_room: roomId, p_locked: !locked }), locked ? 'Room unlocked.' : 'Room locked.')}
                        className="flex items-center gap-1 rounded px-2 py-1 hover:bg-accent"
                    >
                        {locked ? <LockOpen size={14} /> : <Lock size={14} />}
                        {locked ? 'Unlock room' : 'Lock room (invite only)'}
                    </button>
                    <div className="flex flex-wrap items-center gap-1">
                        <select value={inviteRole} onChange={(e) => setInviteRole(e.target.value as 'editor' | 'viewer')} aria-label="Invite role" className="rounded bg-panel px-2 py-1">
                            <option value="editor">Editor</option>
                            <option value="viewer">Viewer</option>
                        </select>
                        <select value={expiry} onChange={(e) => setExpiry(Number(e.target.value))} aria-label="Invite expiry" className="rounded bg-panel px-2 py-1">
                            <option value={1}>1 hour</option>
                            <option value={24}>1 day</option>
                            <option value={168}>7 days</option>
                        </select>
                        <button onClick={createInvite} className="flex items-center gap-1 rounded bg-accent px-2 py-1 hover:bg-accent-hover">
                            <Link2 size={14} /> Create invite
                        </button>
                    </div>
                    {invite && (
                        <div className="flex items-center gap-1">
                            <input readOnly value={invite} aria-label="Invite link" className="flex-1 min-w-0 rounded bg-panel px-2 py-1 text-xs" onFocus={(e) => e.target.select()} />
                            <button onClick={copyInvite} aria-label="Copy invite link" className="rounded p-1 hover:bg-accent"><Copy size={14} /></button>
                        </div>
                    )}
                    <button
                        onClick={() => {
                            setInvite(null)
                            call(() => supabase.rpc('revoke_invites', { p_room: roomId }), 'All invite links revoked.')
                        }}
                        className="text-xs text-muted hover:text-white"
                    >
                        Revoke all invite links
                    </button>
                </div>
            )}

            <ul>
                {members.map((m) => (
                    <li key={m.userId} className="flex items-center gap-2 border-b border-accent/50 px-3 py-2">
                        <Avatar name={m.name} color={m.color ?? colorFor(m.userId)} url={m.avatarUrl} ring={online.has(m.userId) ? '#6eeb83' : undefined} />
                        <div className="min-w-0 flex-1">
                            <p className="truncate">{m.name}{m.userId === myId && <span className="text-muted"> (you)</span>}</p>
                            <p className="text-xs text-muted">
                                {online.has(m.userId) ? 'Online' : `Last seen ${new Date(m.lastSeenAt).toLocaleString()}`}
                            </p>
                        </div>
                        {owner && m.userId !== myId ? (
                            <>
                                <select
                                    value={m.role}
                                    aria-label={`Role of ${m.name}`}
                                    onChange={(e) => call(() => supabase.rpc('set_member_role', { p_room: roomId, p_user: m.userId, p_role: e.target.value as Role }))}
                                    className="rounded bg-panel px-1 py-0.5 text-xs"
                                >
                                    <option value="owner">Owner</option>
                                    <option value="editor">Editor</option>
                                    <option value="viewer">Viewer</option>
                                </select>
                                {m.role !== 'owner' && (
                                    <button
                                        aria-label={`Remove ${m.name}`}
                                        title="Remove from room"
                                        onClick={() => {
                                            if (window.confirm(`Remove ${m.name} from this room?`)) call(() => supabase.rpc('remove_member', { p_room: roomId, p_user: m.userId }))
                                        }}
                                        className="rounded p-1 text-muted hover:bg-accent hover:text-white"
                                    >
                                        <UserMinus size={14} />
                                    </button>
                                )}
                            </>
                        ) : (
                            <span className="text-xs capitalize text-muted">{m.role}</span>
                        )}
                    </li>
                ))}
            </ul>
        </div>
    )
}
