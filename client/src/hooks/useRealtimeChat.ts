import { useCallback, useEffect, useRef, useState } from 'react'

import { supabase } from '../lib/supabase'
import type { ChatMessage } from '../lib/chat'

interface UseRealtimeChatProps {
  roomName: string
  user: { id: string; name: string }
}

const EVENT_MESSAGE_TYPE = 'message'

export function useRealtimeChat({ roomName, user }: UseRealtimeChatProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null)
  const [isConnected, setIsConnected] = useState(false)

  useEffect(() => {
    const channel = supabase.channel(`chat:${roomName}`)

    channel
      .on('broadcast', { event: EVENT_MESSAGE_TYPE }, (payload) => {
        setMessages((current) => [...current, payload.payload as ChatMessage])
      })
      .subscribe((status) => {
        setIsConnected(status === 'SUBSCRIBED')
      })

    channelRef.current = channel

    return () => {
      channelRef.current = null
      supabase.removeChannel(channel)
    }
  }, [roomName])

  const { id: userId, name: userName } = user

  const sendMessage = useCallback(
    async (content: string) => {
      const channel = channelRef.current
      if (!channel || !isConnected) return

      const message: ChatMessage = {
        id: crypto.randomUUID(),
        content,
        user: { id: userId, name: userName },
        createdAt: new Date().toISOString(),
      }

      // Update local state immediately for the sender
      setMessages((current) => [...current, message])

      await channel.send({
        type: 'broadcast',
        event: EVENT_MESSAGE_TYPE,
        payload: message,
      })
    },
    [isConnected, userId, userName]
  )

  return { messages, sendMessage, isConnected }
}
