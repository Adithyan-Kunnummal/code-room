import { describe, expect, it } from 'vitest'
import type { User } from '@supabase/supabase-js'
import { cn } from './cn'
import { downloadName, validateFileName } from './fileName'
import { mergeMessages, type ChatMessage } from './chat'
import { formatRunStatus, hasNoOutput, type RunResult } from './runResult'
import { displayName, randomGuestName } from './names'
import { isRoomId } from './roomId'

describe('cn', () => {
    it('joins truthy classes and keeps the base', () => {
        const own = true
        expect(cn('base a', own && 'b', !own && 'c', null, undefined)).toBe('base a b')
    })
})

describe('validateFileName', () => {
    it('trims and strips a trailing .js', () => {
        expect(validateFileName('  foo.js ')).toEqual({ ok: true, name: 'foo' })
        expect(validateFileName('foo.JS')).toEqual({ ok: true, name: 'foo' })
    })
    it('rejects empty, long and forbidden names', () => {
        expect(validateFileName('   ').ok).toBe(false)
        expect(validateFileName('.js').ok).toBe(false)
        expect(validateFileName('a'.repeat(65)).ok).toBe(false)
        for (const ch of '/\\:*?"<>|') expect(validateFileName(`a${ch}b`).ok).toBe(false)
    })
    it('builds download names without doubling the extension', () => {
        expect(downloadName('foo.js')).toBe('foo.js')
        expect(downloadName('')).toBe('untitled.js')
    })
})

describe('mergeMessages', () => {
    const msg = (id: string, createdAt: string): ChatMessage => ({ id, content: id, createdAt, user: { id: 'u', name: 'U' } })
    it('dedupes by id and sorts by time', () => {
        const a = msg('a', '2026-01-01T00:00:02Z')
        const b = msg('b', '2026-01-01T00:00:01Z')
        expect(mergeMessages([a], [b, a]).map((m) => m.id)).toEqual(['b', 'a'])
    })
})

describe('formatRunStatus', () => {
    const base: RunResult = { stdout: '', stderr: '', output: '', exitCode: 0, signal: null, durationMs: 43 }
    it('reports exit code and duration', () => {
        expect(formatRunStatus({ ...base, exitCode: 1 })).toEqual({ text: 'Exited with code 1 · 43 ms', ok: false })
        expect(formatRunStatus(base).ok).toBe(true)
    })
    it('reports a timeout kill', () => {
        expect(formatRunStatus({ ...base, exitCode: null, signal: 'SIGKILL', durationMs: 3050 }).text).toBe(
            'Killed (SIGKILL): time limit exceeded'
        )
    })
    it('detects empty output only on success', () => {
        expect(hasNoOutput(base)).toBe(true)
        expect(hasNoOutput({ ...base, exitCode: 1 })).toBe(false)
        expect(hasNoOutput({ ...base, stderr: 'x' })).toBe(false)
    })
})

describe('names', () => {
    it('generates adjective + animal + number', () => {
        expect(randomGuestName()).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+ \d{1,2}$/)
    })
    it('prefers the Google full name for signed-in users', () => {
        const user = { is_anonymous: false, user_metadata: { name: 'Quiet Otter 1', full_name: 'Ada Lovelace' } } as unknown as User
        expect(displayName(user)).toBe('Ada Lovelace')
        expect(displayName({ ...user, is_anonymous: true } as User)).toBe('Quiet Otter 1')
    })
})

describe('isRoomId', () => {
    it('accepts UUIDs only', () => {
        expect(isRoomId('00000000-0000-4000-8000-000000000001')).toBe(true)
        expect(isRoomId('abc')).toBe(false)
    })
})
