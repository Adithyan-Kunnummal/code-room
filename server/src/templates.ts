import { randomBytes } from 'node:crypto'

/** Interview problems. Test cases stay on the server; clients only see pass/fail. */
export interface TestCase {
    args: unknown[]
    expected: unknown
}

interface Variant {
    fn: string
    file: string
    starter: string
}

export interface Template {
    id: string
    title: string
    difficulty: 'easy' | 'medium'
    description: string
    variants: Record<'javascript' | 'python', Variant>
    tests: TestCase[]
}

export const TEMPLATES: Template[] = [
    {
        id: 'two-sum',
        title: 'Two Sum',
        difficulty: 'easy',
        description:
            'Given an array of integers `nums` and an integer `target`, return the indices of the two numbers that add up to `target`, in increasing order.\n\nEach input has exactly one solution, and you may not use the same element twice.\n\nExample: `nums = [2, 7, 11, 15], target = 9` → `[0, 1]`',
        variants: {
            javascript: { fn: 'twoSum', file: 'solution.js', starter: 'function twoSum(nums, target) {\n    // your code here\n}\n\nconsole.log(twoSum([2, 7, 11, 15], 9))\n' },
            python: { fn: 'two_sum', file: 'solution.py', starter: 'def two_sum(nums, target):\n    # your code here\n    pass\n\n\nprint(two_sum([2, 7, 11, 15], 9))\n' },
        },
        tests: [
            { args: [[2, 7, 11, 15], 9], expected: [0, 1] },
            { args: [[3, 2, 4], 6], expected: [1, 2] },
            { args: [[3, 3], 6], expected: [0, 1] },
            { args: [[-1, -2, -3, -4, -5], -8], expected: [2, 4] },
            { args: [[0, 4, 3, 0], 0], expected: [0, 3] },
        ],
    },
    {
        id: 'valid-parentheses',
        title: 'Valid Parentheses',
        difficulty: 'easy',
        description:
            'Given a string `s` containing only `()[]{}`, return `true` if every bracket is closed by the same type of bracket in the correct order.\n\nExample: `"()[]{}"` → `true`, `"(]"` → `false`',
        variants: {
            javascript: { fn: 'isValid', file: 'solution.js', starter: 'function isValid(s) {\n    // your code here\n}\n\nconsole.log(isValid("()[]{}"))\n' },
            python: { fn: 'is_valid', file: 'solution.py', starter: 'def is_valid(s):\n    # your code here\n    pass\n\n\nprint(is_valid("()[]{}"))\n' },
        },
        tests: [
            { args: ['()'], expected: true },
            { args: ['()[]{}'], expected: true },
            { args: ['(]'], expected: false },
            { args: ['([)]'], expected: false },
            { args: ['{[]}'], expected: true },
            { args: [''], expected: true },
            { args: ['(('], expected: false },
        ],
    },
    {
        id: 'fizzbuzz',
        title: 'FizzBuzz',
        difficulty: 'easy',
        description:
            'Return a list of strings for the numbers 1 to `n`: "Fizz" for multiples of 3, "Buzz" for multiples of 5, "FizzBuzz" for multiples of both, and the number itself otherwise.\n\nExample: `n = 5` → `["1", "2", "Fizz", "4", "Buzz"]`',
        variants: {
            javascript: { fn: 'fizzBuzz', file: 'solution.js', starter: 'function fizzBuzz(n) {\n    // your code here\n}\n\nconsole.log(fizzBuzz(15))\n' },
            python: { fn: 'fizz_buzz', file: 'solution.py', starter: 'def fizz_buzz(n):\n    # your code here\n    pass\n\n\nprint(fizz_buzz(15))\n' },
        },
        tests: [
            { args: [1], expected: ['1'] },
            { args: [3], expected: ['1', '2', 'Fizz'] },
            { args: [5], expected: ['1', '2', 'Fizz', '4', 'Buzz'] },
            { args: [15], expected: ['1', '2', 'Fizz', '4', 'Buzz', 'Fizz', '7', '8', 'Fizz', 'Buzz', '11', 'Fizz', '13', '14', 'FizzBuzz'] },
            { args: [0], expected: [] },
        ],
    },
]

export function findTemplate(id: string | null | undefined): Template | undefined {
    return TEMPLATES.find((t) => t.id === id)
}

export function publicTemplate(t: Template) {
    return {
        id: t.id,
        title: t.title,
        difficulty: t.difficulty,
        description: t.description,
        languages: Object.keys(t.variants),
        testCount: t.tests.length,
    }
}

export function templateLanguage(lang: string): 'javascript' | 'python' | null {
    return lang === 'javascript' || lang === 'python' ? lang : null
}

/**
 * Append a harness to the candidate's code that runs every case and prints one
 * marker line per case. The marker has a per-run nonce so ordinary output can't
 * be mistaken for a result.
 */
export function buildHarness(t: Template, lang: 'javascript' | 'python', code: string) {
    const nonce = randomBytes(8).toString('hex')
    const marker = `__CASE_${nonce}__`
    const cases = JSON.stringify(t.tests)
    const fn = t.variants[lang].fn
    if (lang === 'javascript') {
        return {
            marker,
            source: `${code}
;(() => {
  const __cases = ${cases};
  __cases.forEach((c, i) => {
    try {
      const got = ${fn}(...c.args);
      console.log(${JSON.stringify(marker)} + JSON.stringify({ i, ok: JSON.stringify(got) === JSON.stringify(c.expected) }));
    } catch (e) {
      console.log(${JSON.stringify(marker)} + JSON.stringify({ i, ok: false, error: String((e && e.message) || e) }));
    }
  });
})();
`,
        }
    }
    return {
        marker,
        source: `${code}

import json as __json
__cases = __json.loads(${JSON.stringify(cases)})
for __i, __c in enumerate(__cases):
    try:
        __got = ${fn}(*__c["args"])
        __ok = __json.dumps(__got, sort_keys=True) == __json.dumps(__c["expected"], sort_keys=True)
        print(${JSON.stringify(marker)} + __json.dumps({"i": __i, "ok": __ok}))
    except Exception as __e:
        print(${JSON.stringify(marker)} + __json.dumps({"i": __i, "ok": False, "error": str(__e)}))
`,
    }
}

export interface CaseResult {
    index: number
    ok: boolean
    error?: string
}

/** Split harness output into case results and the candidate's own stdout. */
export function parseHarness(stdout: string, marker: string, total: number) {
    const results = new Map<number, CaseResult>()
    const rest: string[] = []
    for (const line of stdout.split('\n')) {
        if (!line.startsWith(marker)) {
            rest.push(line)
            continue
        }
        try {
            const r = JSON.parse(line.slice(marker.length)) as { i: number; ok: boolean; error?: string }
            const result: CaseResult = { index: r.i, ok: r.ok === true }
            if (r.error) result.error = r.error.slice(0, 300)
            results.set(r.i, result)
        } catch {
            rest.push(line)
        }
    }
    const cases: CaseResult[] = Array.from({ length: total }, (_, i) => results.get(i) ?? { index: i, ok: false, error: 'did not run' })
    return { cases, passed: cases.filter((c) => c.ok).length, total, stdout: rest.join('\n') }
}
