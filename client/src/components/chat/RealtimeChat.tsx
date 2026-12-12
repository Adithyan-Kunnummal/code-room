import { Send } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'

import { ChatMessageItem } from './ChatMessage'
import { cn } from '../../lib/cn'
import { mergeMessages, type ChatMessage } from '../../lib/chat'
import { useChatScroll } from '../../hooks/useChatScroll'
import { useRealtimeChat } from '../../hooks/useRealtimeChat'

interface RealtimeChatProps {
  roomName: string
  user: { id: string; name: string }
  onMessage?: (messages: ChatMessage[]) => void
  messages?: ChatMessage[]
}

const NO_MESSAGES: ChatMessage[] = []

/**
 * Realtime chat component
 * @param roomName - The name of the room to join. Each room is a unique chat.
 * @param user - The current user's id and display name
 * @param onMessage - The callback function to handle the messages. Useful if you want to store the messages in a database.
 * @param messages - The messages to display in the chat. Useful if you want to display messages from a database.
 * @returns The chat component
 */
export const RealtimeChat = ({
  roomName,
  user,
  onMessage,
  messages: initialMessages = NO_MESSAGES,
}: RealtimeChatProps) => {
  const { containerRef, scrollToBottom } = useChatScroll()

  const {
    messages: realtimeMessages,
    sendMessage,
    isConnected,
  } = useRealtimeChat({
    roomName,
    user,
  })
  const [newMessage, setNewMessage] = useState('')

  const allMessages = useMemo(
    () => mergeMessages(initialMessages, realtimeMessages),
    [initialMessages, realtimeMessages]
  )

  useEffect(() => {
    if (onMessage) {
      onMessage(allMessages)
    }
  }, [allMessages, onMessage])

  useEffect(() => {
    // Scroll to bottom whenever messages change
    scrollToBottom()
  }, [allMessages, scrollToBottom])

  const handleSendMessage = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault()
      if (!newMessage.trim() || !isConnected) return

      sendMessage(newMessage)
      setNewMessage('')
    },
    [newMessage, isConnected, sendMessage]
  )

  const canSend = isConnected && !!newMessage.trim()

  return (
    <div className="flex flex-col h-full w-full text-white antialiased min-h-0">
      {/* Messages */}
      <div ref={containerRef} className="scroll-themed flex-1 overflow-y-auto p-4 min-h-0">
        {allMessages.length === 0 ? (
          <div className="text-center text-sm text-muted">
            No messages yet. Start the conversation!
          </div>
        ) : null}
        <div className="space-y-1">
          {allMessages.map((message, index) => {
            const prevMessage = index > 0 ? allMessages[index - 1] : null
            const showHeader = !prevMessage || prevMessage.user.id !== message.user.id

            return (
              <ChatMessageItem
                key={message.id}
                message={message}
                isOwnMessage={message.user.id === user.id}
                showHeader={showHeader}
              />
            )
          })}
        </div>
      </div>

      <form onSubmit={handleSendMessage} className="flex w-full items-center gap-2 border-t border-accent p-3">
        <input
          className={cn(
            'text-white rounded-full bg-black text-sm px-4 py-2 transition-all duration-300 focus:outline-none focus:ring-1 focus:ring-muted disabled:opacity-50',
            canSend ? 'w-[calc(100%-44px)]' : 'w-full'
          )}
          type="text"
          value={newMessage}
          onChange={(e) => setNewMessage(e.target.value)}
          placeholder={isConnected ? 'Type a message...' : 'Connecting to chat...'}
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
