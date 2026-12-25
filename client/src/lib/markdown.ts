/**
 * Minimal Markdown for chat: fenced code blocks, `inline code`, **bold**, _italic_,
 * http(s) links and L42 line references. Renders React elements, never HTML strings.
 */

export interface Block {
    kind: 'code' | 'text'
    lang: string
    content: string
}

export function parseBlocks(text: string): Block[] {
    const blocks: Block[] = []
    const fence = /```([\w+#.-]*)[^\n]*\n([\s\S]*?)(?:```|$)/g
    let last = 0
    for (let m = fence.exec(text); m; m = fence.exec(text)) {
        if (m.index > last) blocks.push({ kind: 'text', lang: '', content: text.slice(last, m.index) })
        blocks.push({ kind: 'code', lang: m[1] ?? '', content: (m[2] ?? '').replace(/\n$/, '') })
        last = fence.lastIndex
    }
    if (last < text.length) blocks.push({ kind: 'text', lang: '', content: text.slice(last) })
    return blocks
}

export function codeBlocks(text: string): Block[] {
    return parseBlocks(text).filter((b) => b.kind === 'code')
}

