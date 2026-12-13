import { cn } from '../../lib/cn'
import type { ChatMessage } from '../../lib/chat'
import type { Block } from '../../lib/markdown'
import { Markdown } from '../Markdown'

interface ChatMessageItemProps {
  message: ChatMessage
  isOwnMessage: boolean
  showHeader: boolean
  onLine?: (line: number) => void
  /** Offered under code blocks of assistant replies. */
  onApply?: (block: Block) => void
}

export const ChatMessageItem = ({ message, isOwnMessage, showHeader, onLine, onApply }: ChatMessageItemProps) => {
  const assistant = message.kind === 'assistant'
  return (
    <div className={cn('flex mt-2 text-white', isOwnMessage ? 'justify-end' : 'justify-start')}>
      <div className={cn(assistant ? 'max-w-[95%]' : 'max-w-[75%]', 'w-fit flex flex-col gap-1', isOwnMessage && 'items-end')}>
        {showHeader && !assistant && (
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
            'py-2 px-3 rounded-xl text-sm w-fit break-words whitespace-pre-wrap min-w-0 max-w-full',
            assistant ? 'bg-black/40 border border-accent' : isOwnMessage ? 'bg-accent' : 'bg-panel'
          )}
        >
          <Markdown
            text={message.content}
            {...(onLine ? { onLine } : {})}
            renderCode={(block) =>
              assistant && onApply && !message.streaming ? (
                <button onClick={() => onApply(block)} className="mt-1 rounded bg-accent px-2 py-0.5 text-xs hover:bg-accent-hover">
                  Apply suggestion…
                </button>
              ) : null
            }
          />
          {message.streaming && <span className="animate-pulse"> ▍</span>}
        </div>
      </div>
    </div>
  )
}
