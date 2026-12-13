export interface ChatMessage {
    id: string
    content: string
    user: {
        id: string
        name: string
    }
    createdAt: string
    kind?: 'user' | 'assistant'
    /** An assistant reply still streaming in. */
    streaming?: boolean
}

/** Merge message lists, dropping duplicate ids (earlier lists win) and sorting by creation time. */
export function mergeMessages(...lists: ChatMessage[][]): ChatMessage[] {
    const byId = new Map<string, ChatMessage>()
    for (const list of lists) for (const m of list) if (!byId.has(m.id)) byId.set(m.id, m)
    return [...byId.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt))
}

/** "/ai why does this loop never end?" → the question; anything else → null. */
export function parseAiCommand(input: string): string | null {
    const m = /^\/ai\s+([\s\S]+)/i.exec(input.trim())
    return m ? m[1]!.trim() : null
}
