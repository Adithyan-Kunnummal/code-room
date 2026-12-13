import { useEffect, useRef, useState } from 'react'
import { supabase } from '../../lib/supabase'

const SAVE_DELAY_MS = 800

/** Private notes per user and room (RLS: only the author can read them). */
export default function NotesPanel({ roomId, userId }: { roomId: string; userId: string }) {
    const [content, setContent] = useState('')
    const [state, setState] = useState<'loading' | 'saved' | 'saving' | 'error'>('loading')
    const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

    useEffect(() => {
        let cancelled = false
        supabase
            .from('room_notes')
            .select('content')
            .eq('room_id', roomId)
            .eq('user_id', userId)
            .maybeSingle()
            .then(({ data }) => {
                if (cancelled) return
                setContent(data?.content ?? '')
                setState('saved')
            })
        return () => {
            cancelled = true
            clearTimeout(timer.current)
        }
    }, [roomId, userId])

    function change(value: string) {
        setContent(value)
        setState('saving')
        clearTimeout(timer.current)
        timer.current = setTimeout(async () => {
            const { error } = await supabase
                .from('room_notes')
                .upsert({ room_id: roomId, user_id: userId, content: value, updated_at: new Date().toISOString() })
            setState(error ? 'error' : 'saved')
        }, SAVE_DELAY_MS)
    }

    return (
        <div className="h-full flex flex-col p-3 gap-1 min-h-0">
            <p className="text-xs text-muted">
                Private notes, visible only to you.{' '}
                {state === 'saving' ? 'Saving…' : state === 'error' ? <span className="text-danger">Not saved</span> : state === 'saved' ? 'Saved' : ''}
            </p>
            <textarea
                value={content}
                disabled={state === 'loading'}
                maxLength={20000}
                onChange={(e) => change(e.target.value)}
                aria-label="Private notes"
                className="flex-1 min-h-0 resize-none rounded bg-panel p-2 text-sm outline-none focus:ring-1 focus:ring-muted"
            />
        </div>
    )
}
