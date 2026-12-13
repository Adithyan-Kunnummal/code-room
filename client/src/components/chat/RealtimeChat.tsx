import { Send, Sparkles, Square } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'

import { ChatMessageItem } from './ChatMessage'
import { cn } from '../../lib/cn'
import { parseAiCommand } from '../../lib/chat'
import type { Block } from '../../lib/markdown'
import { useChatScroll } from '../../hooks/useChatScroll'
import type { Chat } from '../../hooks/useRealtimeChat'
import { AI_ACTIONS, type AiAction } from '../../hooks/useAssistant'

interface RealtimeChatProps {
  chat: Chat
  user: { id: string; name: string }
  onLine?: (line: number) => void
  /** Present when the assistant is enabled and the user may use it. */
  ai?: { ask: (action: AiAction, prompt?: string) => void; stop: () => void; busy: boolean; onApply: (block: Block) => void }
}

export const RealtimeChat = ({ chat, user, onLine, ai }: RealtimeChatProps) => {
  const { containerRef, scrollToBottom } = useChatScroll()
  const { messages, sendMessage, isConnected, typing, notifyTyping, hasMore, loadOlder, error, clearError } = chat
  const [newMessage, setNewMessage] = useState('')
  const loadingOlder = useRef(false)

  useEffect(() => {
    // Keep the scroll position when older messages are prepended
    if (loadingOlder.current) loadingOlder.current = false
    else scrollToBottom()
  }, [messages, scrollToBottom])

  const onScroll = useCallback(async (e: React.UIEvent<HTMLDivElement>) => {
    if (e.currentTarget.scrollTop > 0 || !hasMore || loadingOlder.current) return
    loadingOlder.current = true
    await loadOlder()
  }, [hasMore, loadOlder])

  const handleSendMessage = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault()
      const text = newMessage.trim()
      if (!text || !isConnected) return
      const question = parseAiCommand(text)
      if (question !== null && ai) ai.ask('ask', question)
      else sendMessage(text.slice(0, 4000))
      setNewMessage('')
    },
    [newMessage, isConnected, sendMessage, ai]
  )

  const canSend = isConnected && !!newMessage.trim()

  return (
    <div className="flex flex-col h-full w-full text-white antialiased min-h-0">
      {error && (
        <div role="alert" className="flex justify-between gap-2 border-b border-danger px-3 py-1 text-xs text-danger">
          {error}
          <button onClick={clearError} aria-label="Dismiss error">×</button>
        </div>
      )}
      <div ref={containerRef} onScroll={onScroll} className="scroll-themed flex-1 overflow-y-auto p-4 min-h-0">
        {hasMore && <p className="text-center text-xs text-muted">Scroll up for older messages</p>}
        {messages.length === 0 ? (
          <div className="text-center text-sm text-muted">
            No messages yet. Start the conversation!
          </div>
        ) : null}
        <div className="space-y-1">
          {messages.map((message, index) => {
            const prevMessage = index > 0 ? messages[index - 1] : null
            const showHeader = !prevMessage || prevMessage.user.id !== message.user.id || prevMessage.kind !== message.kind

            return (
              <ChatMessageItem
                key={message.id}
                message={message}
                isOwnMessage={message.kind !== 'assistant' && message.user.id === user.id}
                showHeader={showHeader}
                {...(onLine ? { onLine } : {})}
                {...(ai ? { onApply: ai.onApply } : {})}
              />
            )
          })}
        </div>
      </div>

      <p className="h-4 px-3 text-xs text-muted" aria-live="polite">
        {typing.length > 0 && `${typing.map((t) => t.name).join(', ')} ${typing.length === 1 ? 'is' : 'are'} typing…`}
      </p>

      {ai && (
        <div className="flex flex-wrap items-center gap-1 border-t border-accent px-3 pt-2 text-xs">
          <Sparkles size={14} className="text-warning" />
          {AI_ACTIONS.map((a) => (
            <button
              key={a.action}
              disabled={ai.busy}
              onClick={() => ai.ask(a.action)}
              className="rounded bg-panel px-2 py-0.5 hover:bg-accent disabled:opacity-50"
            >
              {a.label}
            </button>
          ))}
          {ai.busy && (
            <button onClick={ai.stop} className="flex items-center gap-1 rounded bg-panel px-2 py-0.5 hover:bg-accent">
              <Square size={10} /> Stop
            </button>
          )}
        </div>
      )}

      <form onSubmit={handleSendMessage} className="flex w-full items-center gap-2 p-3">
        <input
          className={cn(
            'text-white rounded-full bg-black text-sm px-4 py-2 transition-all duration-300 focus:outline-none focus:ring-1 focus:ring-muted disabled:opacity-50',
            canSend ? 'w-[calc(100%-44px)]' : 'w-full'
          )}
          type="text"
          value={newMessage}
          maxLength={4000}
          onChange={(e) => {
            setNewMessage(e.target.value)
            notifyTyping()
          }}
          placeholder={isConnected ? (ai ? 'Message, or /ai ask the assistant' : 'Type a message...') : 'Connecting to chat...'}
          aria-label="Chat message"
          disabled={!isConnected}
        />
        {canSend && (
          <button
            className="text-white aspect-square rounded-full bg-accent hover:bg-accent-hover p-2"
            type="submit"
            aria-label="Send message"
          >
            <Send className="size-4" />
          </button>
        )}
      </form>
    </div>
  )
}
