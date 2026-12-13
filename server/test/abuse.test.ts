import { beforeAll, describe, expect, it } from 'vitest'
import { createPistonClient, type PistonStage } from '../src/piston.ts'
import { SANDBOX_LIMITS } from '../src/execute.ts'
import { MAX_OUTPUT_BYTES, truncateOutput } from '../src/observability.ts'

/**
 * Hostile programs against a real Piston. Runs only when PISTON_URL is set
 * (CI's sandbox job, or `PISTON_URL=http://localhost:2000 npm test` locally).
 */
const PISTON_URL = process.env.PISTON_URL

describe.skipIf(!PISTON_URL)('sandbox abuse', () => {
    const piston = createPistonClient(PISTON_URL ?? '', 20_000)
    let version = ''

    beforeAll(async () => {
        const runtimes = await piston.runtimes()
        version = runtimes.find((r) => r.language === 'javascript')!.version
    })

    async function run(code: string): Promise<PistonStage> {
        const started = Date.now()
        const res = await piston.execute({ language: 'javascript', version, files: [{ content: code }], stdin: '', args: [], ...SANDBOX_LIMITS })
        if (!res.ok) throw new Error(res.message)
        // The sandbox must end every run within its limits plus overhead.
        expect(Date.now() - started).toBeLessThan(SANDBOX_LIMITS.run_timeout + 5_000)
        return res.run
    }

    it('kills an infinite loop at the time limit', async () => {
        const r = await run('while (true) {}')
        expect(r.signal).toBe('SIGKILL')
    }, 20_000)

    it('stops a fork bomb', async () => {
        const r = await run(`
            const { spawn } = require('child_process')
            for (;;) spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'])
        `)
        expect(r.code === 0 && !r.signal).toBe(false)
    }, 20_000)

    it('caps huge output', async () => {
        const r = await run('for (;;) process.stdout.write("x".repeat(65536))')
        expect(r.code === 0 && !r.signal).toBe(false)
        expect(truncateOutput(r.stdout).length).toBeLessThanOrEqual(MAX_OUTPUT_BYTES + 200)
    }, 20_000)

    it('has no network access', async () => {
        const r = await run(`
            fetch('https://example.com').then(() => console.log('NETWORK OK'), (e) => console.log('blocked', e.cause?.code ?? e.message))
        `)
        expect(r.stdout).not.toContain('NETWORK OK')
    }, 20_000)

    it('cannot exhaust memory', async () => {
        const r = await run('const a = []; for (;;) a.push(new Array(1e6).fill(1))')
        expect(r.code === 0 && !r.signal).toBe(false)
    }, 20_000)
})
