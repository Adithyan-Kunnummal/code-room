import { describe, expect, it } from 'vitest'
import type { User } from '@supabase/supabase-js'
import { cn } from './cn'
import * as Y from 'yjs'
import { addFile, deleteFile, fileText, isRunning, listFiles, META_KEY, switchLanguage, validateName } from './roomDoc'
import { codeBlocks, parseBlocks } from './markdown'
import { gistId } from './projectFiles'
import { mergeMessages, parseAiCommand, type ChatMessage } from './chat'
import { formatRunStatus, hasNoOutput, type RunResult } from './runResult'
import { displayName, randomGuestName } from './names'

describe('cn', () => {
    it('joins truthy classes and keeps the base', () => {
        const own = true
        expect(cn('base a', own && 'b', !own && 'c', null, undefined)).toBe('base a b')
    })
})

describe('roomDoc', () => {
    function room(language = 'javascript') {
        const doc = new Y.Doc()
        doc.getMap(META_KEY).set('language', language)
        return doc
    }

    it('validates names and rejects duplicates', () => {
        const doc = room()
        addFile(doc, 'main.js', '')
        expect(validateName(doc, ' util.js ')).toEqual({ ok: true, name: 'util.js' })
        expect(validateName(doc, 'MAIN.js').ok).toBe(false)
        expect(validateName(doc, '').ok).toBe(false)
        for (const ch of '/\\:*?"<>|') expect(validateName(doc, `a${ch}b`).ok).toBe(false)
    })

    it('keeps a valid entry file when files are added and deleted', () => {
        const doc = room()
        const a = addFile(doc, 'a.js', '1')
        const b = addFile(doc, 'b.js', '2')
        expect(doc.getMap(META_KEY).get('entry')).toBe(a)
        deleteFile(doc, a)
        expect(doc.getMap(META_KEY).get('entry')).toBe(b)
        expect(listFiles(doc).map((f) => f.name)).toEqual(['b.js'])
    })

    it('swaps an untouched starter when switching language', () => {
        const doc = room()
        const id = addFile(doc, 'main.js', 'console.log("Hello, world!")\n')
        switchLanguage(doc, 'python')
        expect(listFiles(doc)[0]!.name).toBe('main.py')
        expect(fileText(doc, id)!.toString()).toBe('print("Hello, world!")\n')
    })

    it('keeps edited code but renames the extension when switching language', () => {
        const doc = room()
        const id = addFile(doc, 'solve.js', 'let x = 1\n')
        switchLanguage(doc, 'typescript')
        expect(listFiles(doc)[0]!.name).toBe('solve.ts')
        expect(fileText(doc, id)!.toString()).toBe('let x = 1\n')
    })

    it('treats old running state as stale', () => {
        expect(isRunning({ status: 'running', startedAt: 1000 }, 2000)).toBe(true)
        expect(isRunning({ status: 'running', startedAt: 1000 }, 60_000)).toBe(false)
        expect(isRunning({ status: 'done', startedAt: 1000 }, 2000)).toBe(false)
    })
})

describe('markdown', () => {
    it('splits fenced code from text', () => {
        const blocks = parseBlocks('Try:\n```js\nconst a = 1\n```\nDone')
        expect(blocks.map((b) => b.kind)).toEqual(['text', 'code', 'text'])
        expect(codeBlocks('```py\nprint(1)\n```')[0]).toEqual({ kind: 'code', lang: 'py', content: 'print(1)' })
    })
    it('keeps an unterminated fence as code while streaming', () => {
        expect(codeBlocks('```js\nlet x')[0]!.content).toBe('let x')
    })
})

describe('chat commands and imports', () => {
    it('parses /ai questions', () => {
        expect(parseAiCommand('/ai why?')).toBe('why?')
        expect(parseAiCommand('hello /ai')).toBeNull()
    })
    it('extracts gist ids from URLs', () => {
        expect(gistId('https://gist.github.com/someone/0123456789abcdef0123')).toBe('0123456789abcdef0123')
        expect(gistId('not a gist')).toBeNull()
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
