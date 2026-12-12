export interface ChatMessage {
    id: string
    content: string
    user: {
        id: string
        name: string
    }
    createdAt: string
}

/** Merge message lists, dropping duplicate ids and sorting by creation time. */
export function mergeMessages(...lists: ChatMessage[][]): ChatMessage[] {
    const byId = new Map<string, ChatMessage>()
    for (const list of lists) for (const m of list) if (!byId.has(m.id)) byId.set(m.id, m)
    return [...byId.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt))
}
