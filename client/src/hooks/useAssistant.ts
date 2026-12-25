import { useCallback, useRef, useState } from 'react'
import { apiFetch, errorMessage } from '../lib/api'
import type { ChatMessage } from '../lib/chat'

export type AiAction = 'explain' | 'bug' | 'tests' | 'fix' | 'ask'

export const AI_ACTIONS: { action: Exclude<AiAction, 'ask'>; label: string }[] = [
    { action: 'explain', label: 'Explain' },
    { action: 'bug', label: 'Find the bug' },
    { action: 'tests', label: 'Write tests' },
    { action: 'fix', label: 'Fix the error' },
]

interface Options {
    roomId: string
    user: { id: string; name: string }
    publishDraft: (draft: ChatMessage) => void
    onError: (message: string) => void
}

const DRAFT_INTERVAL_MS = 250

/** Streams an assistant answer from POST /ai into the room chat as a shared draft. */
export function useAssistant({ roomId, user, publishDraft, onError }: Options) {
    const [busy, setBusy] = useState(false)
    const abortRef = useRef<AbortController | null>(null)

    const ask = useCallback(
        async (action: AiAction, opts: { fileId?: string; selection?: string; prompt?: string } = {}) => {
            if (abortRef.current) return
            const controller = new AbortController()
            abortRef.current = controller
            setBusy(true)
            const id = crypto.randomUUID()
            const createdAt = new Date().toISOString()
            const header = `**Assistant** · asked by ${user.name} (${action})\n\n`
            const draft = (text: string, streaming: boolean): ChatMessage => ({
                id, createdAt, kind: 'assistant', streaming, content: header + text,
                user: { id: user.id, name: 'Assistant' },
            })
            publishDraft(draft('…', true))

            let text = ''
            try {
                const response = await apiFetch('/ai', {
                    method: 'POST',
                    json: { roomId, messageId: id, action, ...opts },
                    signal: controller.signal,
                })
                const reader = response.body!.getReader()
                const decoder = new TextDecoder()
                let lastSent = 0
                for (;;) {
                    const { done, value } = await reader.read()
                    if (done) break
                    text += decoder.decode(value, { stream: true })
                    if (Date.now() - lastSent > DRAFT_INTERVAL_MS) {
                        lastSent = Date.now()
                        publishDraft(draft(text, true))
                    }
                }
                // The stored copy arrives through Postgres Changes and replaces this draft.
                publishDraft(draft(text, false))
            } catch (error) {
                if ((error as Error).name === 'AbortError') publishDraft(draft(`${text}\n\n_Stopped._`, false))
                else {
                    publishDraft(draft(`${text}\n\n_${errorMessage(error)}_`, false))
                    onError(errorMessage(error))
                }
            } finally {
                abortRef.current = null
                setBusy(false)
            }
        },
        [roomId, user.id, user.name, publishDraft, onError]
    )

    const stop = useCallback(() => abortRef.current?.abort(), [])

    return { ask, stop, busy }
}
