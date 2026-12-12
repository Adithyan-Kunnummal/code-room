import { cn } from '../../lib/cn'
import type { ChatMessage } from '../../lib/chat'

interface ChatMessageItemProps {
  message: ChatMessage
  isOwnMessage: boolean
  showHeader: boolean
}

export const ChatMessageItem = ({ message, isOwnMessage, showHeader }: ChatMessageItemProps) => {
  return (
    <div className={cn('flex mt-2 text-white', isOwnMessage ? 'justify-end' : 'justify-start')}>
      <div className={cn('max-w-[75%] w-fit flex flex-col gap-1', isOwnMessage && 'items-end')}>
        {showHeader && (
          <div className={cn('flex items-center gap-2 text-xs px-1', isOwnMessage && 'flex-row-reverse')}>
            <span className="font-medium">{message.user.name}</span>
            <span className="text-muted">
              {new Date(message.createdAt).toLocaleTimeString('en-US', {
                hour: '2-digit',
                minute: '2-digit',
                hour12: true,
              })}
            </span>
          </div>
        )}
        <div
          className={cn(
            'py-2 px-3 rounded-xl text-sm w-fit break-words whitespace-pre-wrap',
            isOwnMessage ? 'bg-accent' : 'bg-panel'
          )}
        >
          {message.content}
        </div>
      </div>
    </div>
  )
}
