import type { ReactNode } from 'react'
import { parseBlocks, type Block } from '../lib/markdown'

const INLINE = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(_[^_\n]+_)|(https?:\/\/[^\s<>()]+)|\b(L\d{1,6})\b/g

function renderInline(text: string, onLine?: (line: number) => void): ReactNode[] {
    const out: ReactNode[] = []
    let last = 0
    let key = 0
    for (let m = INLINE.exec(text); m; m = INLINE.exec(text)) {
        if (m.index > last) out.push(text.slice(last, m.index))
        const [token] = m
        if (m[1]) out.push(<code key={key++} className="rounded bg-black/40 px-1 font-mono text-[0.85em]">{token.slice(1, -1)}</code>)
        else if (m[2]) out.push(<strong key={key++}>{token.slice(2, -2)}</strong>)
        else if (m[3]) out.push(<em key={key++}>{token.slice(1, -1)}</em>)
        else if (m[4]) out.push(<a key={key++} href={token} target="_blank" rel="noopener noreferrer" className="underline">{token}</a>)
        else if (m[5] && onLine) {
            const line = Number(token.slice(1))
            out.push(
                <button key={key++} type="button" onClick={() => onLine(line)} className="font-mono text-warning underline">
                    {token}
                </button>
            )
        } else out.push(token)
        last = m.index + token.length
    }
    if (last < text.length) out.push(text.slice(last))
    return out
}

export function Markdown({ text, onLine, renderCode }: {
    text: string
    onLine?: (line: number) => void
    renderCode?: (block: Block, index: number) => ReactNode
}) {
    let codeIndex = 0
    return (
        <>
            {parseBlocks(text).map((b, i) =>
                b.kind === 'code' ? (
                    <div key={i} className="my-1">
                        <pre className="scroll-themed overflow-x-auto rounded bg-black/50 p-2 font-mono text-xs whitespace-pre">{b.content}</pre>
                        {renderCode?.(b, codeIndex++)}
                    </div>
                ) : (
                    <span key={i} className="whitespace-pre-wrap">{renderInline(b.content, onLine)}</span>
                )
            )}
        </>
    )
}
