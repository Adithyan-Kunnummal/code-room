import type { OnlineUser } from '../../hooks/useCollabEditor'

interface EditorFooterProps {
    users: OnlineUser[]
}

export default function EditorFooter({ users }: EditorFooterProps) {

    return (
        <footer className="min-h-14 border-t border-accent bg-surface px-6 py-2 flex items-center justify-between gap-4">

            <div className="flex gap-2 flex-wrap">

                {users.length === 0 ? (
                    <div className="h-full">
                        <img className="w-12 object-cover h-full" src="/spinner.svg" alt="loading" />
                    </div>
                ) : (
                    users.map((u) => (
                        <span
                            key={u.id}
                            className="px-3 py-1 rounded-full bg-accent text-sm flex items-center gap-2"
                        >
                            <span className="size-2 rounded-full" style={{ backgroundColor: u.color }} />
                            {u.name}
                            {u.tabs > 1 && <span className="text-muted text-xs">{u.tabs} tabs</span>}
                        </span>
                    ))
                )}

            </div>

            <span className="text-muted text-sm shrink-0">
                {users.length} online
            </span>

        </footer>
    )
}
