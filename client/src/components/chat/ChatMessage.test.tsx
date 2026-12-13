// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { ChatMessageItem } from './ChatMessage'

const message = {
    id: '1',
    content: 'hello',
    createdAt: '2026-01-01T10:00:00Z',
    user: { id: 'u1', name: 'Same Name' },
}

afterEach(cleanup)

function bubbleRow(own: boolean) {
    render(<ChatMessageItem message={message} isOwnMessage={own} showHeader />)
    const bubble = screen.getByText('hello').closest<HTMLElement>('.rounded-xl')!
    return { bubble, column: bubble.parentElement!, row: bubble.parentElement!.parentElement! }
}

describe('ChatMessageItem', () => {
    it('right-aligns own messages and keeps base classes', () => {
        const { bubble, column, row } = bubbleRow(true)
        expect(row.className).toContain('justify-end')
        expect(column.className).toContain('max-w-[75%]')
        expect(column.className).toContain('items-end')
        expect(bubble.className).toContain('rounded-xl')
        expect(bubble.className).toContain('bg-accent')
    })

    it('left-aligns messages from others', () => {
        const { bubble, column, row } = bubbleRow(false)
        expect(row.className).toContain('justify-start')
        expect(column.className).toContain('max-w-[75%]')
        expect(column.className).not.toContain('items-end')
        expect(bubble.className).toContain('bg-panel')
        expect(screen.getByText('Same Name').parentElement!.className).not.toContain('flex-row-reverse')
    })
})
