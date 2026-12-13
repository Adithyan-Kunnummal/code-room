import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { supabase } from '../lib/supabase'
import { mergeMessages, type ChatMessage } from '../lib/chat'

interface UseRealtimeChatProps {
  roomId: string
  user: { id: string; name: string }
}

const PAGE = 100
const TYPING_MS = 3000

type ProfileRef = { display_name: string } | null

interface Row {
  id: string
  content: string
  kind: 'user' | 'assistant'
  created_at: string
  user_id: string
  profiles?: ProfileRef
}

/**
 * Persisted chat: history from chat_messages, live inserts through Postgres Changes,
 * typing indicators and streaming assistant drafts over broadcast.
 */
export function useRealtimeChat({ roomId, user }: UseRealtimeChatProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [drafts, setDrafts] = useState<ChatMessage[]>([])
  const [typing, setTyping] = useState<{ id: string; name: string }[]>([])
  const [isConnected, setIsConnected] = useState(false)
  const [hasMore, setHasMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null)
  const names = useRef(new Map<string, string>())
  const lastTypingSent = useRef(0)

  const toMessage = useCallback((r: Row): ChatMessage => {
    if (r.profiles?.display_name) names.current.set(r.user_id, r.profiles.display_name)
    return {
      id: r.id,
      content: r.content,
      kind: r.kind,
      createdAt: r.created_at,
      user: { id: r.user_id, name: names.current.get(r.user_id) ?? 'Someone' },
    }
  }, [])

  const resolveName = useCallback(async (userId: string) => {
    if (names.current.has(userId)) return
    const { data } = await supabase.from('profiles').select('display_name').eq('user_id', userId).maybeSingle()
    if (!data) return
    names.current.set(userId, data.display_name)
    setMessages((list) => list.map((m) => (m.user.id === userId ? { ...m, user: { ...m.user, name: data.display_name } } : m)))
  }, [])

  useEffect(() => {
    if (!roomId) return
    let cancelled = false
    supabase
      .from('chat_messages')
      .select('id, content, kind, created_at, user_id, profiles(display_name)')
      .eq('room_id', roomId)
      .order('created_at', { ascending: false })
      .limit(PAGE)
      .then(({ data, error }) => {
        if (cancelled) return
        if (error) {
          setError(`Could not load chat history: ${error.message}`)
          return
        }
        setHasMore(data.length === PAGE)
        setMessages((live) => mergeMessages(live, (data as Row[]).map(toMessage)))
      })

    const typingTimers = new Map<string, ReturnType<typeof setTimeout>>()
    const channel = supabase.channel(`chat:${roomId}`)
    channel
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'chat_messages', filter: `room_id=eq.${roomId}` }, (payload) => {
        const message = toMessage(payload.new as Row)
        setMessages((list) => mergeMessages(list, [message]))
        setDrafts((list) => list.filter((d) => d.id !== message.id))
        resolveName(message.user.id)
      })
      .on('broadcast', { event: 'typing' }, ({ payload }) => {
        const who = payload as { id: string; name: string }
        setTyping((list) => (list.some((t) => t.id === who.id) ? list : [...list, who]))
        clearTimeout(typingTimers.get(who.id))
        typingTimers.set(who.id, setTimeout(() => setTyping((list) => list.filter((t) => t.id !== who.id)), TYPING_MS))
      })
      .on('broadcast', { event: 'ai-draft' }, ({ payload }) => {
        const draft = payload as ChatMessage
        setDrafts((list) => [...list.filter((d) => d.id !== draft.id), draft])
      })
      .subscribe((status) => setIsConnected(status === 'SUBSCRIBED'))
    channelRef.current = channel

    return () => {
      cancelled = true
      typingTimers.forEach(clearTimeout)
      channelRef.current = null
      supabase.removeChannel(channel)
    }
  }, [roomId, toMessage, resolveName])

  const loadOlder = useCallback(async () => {
    const oldest = messages[0]
    if (!oldest) return
    const { data, error } = await supabase
      .from('chat_messages')
      .select('id, content, kind, created_at, user_id, profiles(display_name)')
      .eq('room_id', roomId)
      .lt('created_at', oldest.createdAt)
      .order('created_at', { ascending: false })
      .limit(PAGE)
    if (error) {
      setError(error.message)
      return
    }
    setHasMore(data.length === PAGE)
    setMessages((list) => mergeMessages(list, (data as Row[]).map(toMessage)))
  }, [messages, roomId, toMessage])

  const { id: userId, name: userName } = user

  const sendMessage = useCallback(
    async (content: string) => {
      const message: ChatMessage = {
        id: crypto.randomUUID(),
        content,
        kind: 'user',
        user: { id: userId, name: userName },
        createdAt: new Date().toISOString(),
      }
      names.current.set(userId, userName)
      setMessages((list) => mergeMessages(list, [message]))
      // RLS stamps and checks user_id; the client can't post as someone else.
      const { error } = await supabase.from('chat_messages').insert({ id: message.id, room_id: roomId, content })
      if (error) {
        setMessages((list) => list.filter((m) => m.id !== message.id))
        setError(`Message not sent: ${error.message}`)
      }
    },
    [roomId, userId, userName]
  )

  const notifyTyping = useCallback(() => {
    const now = Date.now()
    if (now - lastTypingSent.current < TYPING_MS / 2) return
    lastTypingSent.current = now
    channelRef.current?.send({ type: 'broadcast', event: 'typing', payload: { id: userId, name: userName } })
  }, [userId, userName])

  /** Show a streaming assistant reply locally and to everyone else in the room. */
  const publishDraft = useCallback((draft: ChatMessage) => {
    setDrafts((list) => [...list.filter((d) => d.id !== draft.id), draft])
    channelRef.current?.send({ type: 'broadcast', event: 'ai-draft', payload: draft })
  }, [])

  const dropDraft = useCallback((id: string) => setDrafts((list) => list.filter((d) => d.id !== id)), [])

  const all = useMemo(() => mergeMessages(messages, drafts), [messages, drafts])

  return {
    messages: all,
    sendMessage, loadOlder, hasMore, notifyTyping, publishDraft, dropDraft,
    typing: typing.filter((t) => t.id !== userId),
    isConnected, error, clearError: () => setError(null),
  }
}

export type Chat = ReturnType<typeof useRealtimeChat>
