import { execFileSync, spawnSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { buildHarness, findTemplate, parseHarness, TEMPLATES } from '../src/templates.ts'

const hasPython = spawnSync('python3', ['--version']).status === 0 || spawnSync('python', ['--version']).status === 0
const python = spawnSync('python3', ['--version']).status === 0 ? 'python3' : 'python'

const solutions: Record<string, { javascript: string; python: string }> = {
    'two-sum': {
        javascript: 'function twoSum(nums, t){ const m=new Map(); for(let i=0;i<nums.length;i++){ if(m.has(t-nums[i])) return [m.get(t-nums[i]), i]; m.set(nums[i], i) } }',
        python: 'def two_sum(nums, t):\n    m = {}\n    for i, n in enumerate(nums):\n        if t - n in m:\n            return [m[t - n], i]\n        m[n] = i\n',
    },
    'valid-parentheses': {
        javascript: 'function isValid(s){ const st=[], p={")":"(","]":"[","}":"{"}; for(const c of s){ if(p[c]){ if(st.pop()!==p[c]) return false } else st.push(c) } return st.length===0 }',
        python: 'def is_valid(s):\n    st, p = [], {")": "(", "]": "[", "}": "{"}\n    for c in s:\n        if c in p:\n            if not st or st.pop() != p[c]:\n                return False\n        else:\n            st.append(c)\n    return not st\n',
    },
    fizzbuzz: {
        javascript: 'function fizzBuzz(n){ return Array.from({length:n},(_,i)=>{i++; return i%15===0?"FizzBuzz":i%3===0?"Fizz":i%5===0?"Buzz":String(i)}) }',
        python: 'def fizz_buzz(n):\n    return ["FizzBuzz" if i % 15 == 0 else "Fizz" if i % 3 == 0 else "Buzz" if i % 5 == 0 else str(i) for i in range(1, n + 1)]\n',
    },
}

describe('test harness', () => {
    for (const t of TEMPLATES) {
        it(`${t.id}: a correct JavaScript solution passes every case`, () => {
            const { source, marker } = buildHarness(t, 'javascript', solutions[t.id]!.javascript + '\nconsole.log("debug")')
            const stdout = execFileSync(process.execPath, ['-e', source]).toString()
            const r = parseHarness(stdout, marker, t.tests.length)
            expect(r.passed).toBe(t.tests.length)
            expect(r.stdout.trim()).toBe('debug')
        })

        it.skipIf(!hasPython)(`${t.id}: a correct Python solution passes every case`, () => {
            const { source, marker } = buildHarness(t, 'python', solutions[t.id]!.python)
            const stdout = execFileSync(python, ['-c', source]).toString().replace(/\r/g, '')
            expect(parseHarness(stdout, marker, t.tests.length).passed).toBe(t.tests.length)
        })

        it(`${t.id}: the starter code fails`, () => {
            const { source, marker } = buildHarness(t, 'javascript', t.variants.javascript.starter)
            const stdout = execFileSync(process.execPath, ['-e', source]).toString()
            expect(parseHarness(stdout, marker, t.tests.length).passed).toBeLessThan(t.tests.length)
        })
    }

    it('ignores forged result lines without the nonce', () => {
        const t = findTemplate('fizzbuzz')!
        const { source, marker } = buildHarness(t, 'javascript', 'console.log("__CASE_0000__{\\"i\\":0,\\"ok\\":true}")\nfunction fizzBuzz(){ throw new Error("no") }')
        const stdout = execFileSync(process.execPath, ['-e', source]).toString()
        const r = parseHarness(stdout, marker, t.tests.length)
        expect(r.passed).toBe(0)
        expect(r.cases[0]!.error).toBe('no')
    })

    it('marks cases that never reported as failed', () => {
        expect(parseHarness('', '__CASE_x__', 2).cases).toEqual([
            { index: 0, ok: false, error: 'did not run' },
            { index: 1, ok: false, error: 'did not run' },
        ])
    })
})
