import { useCallback, useState } from 'react'
import { apiJson, errorMessage } from '../lib/api'
import type { RunResult } from '../lib/runResult'

/**
 * Starts runs and test runs. The result itself reaches everyone (including the caller)
 * through the shared run state in the Y.Doc; `error` only covers requests that failed.
 */
export function useCodeRunner(roomId: string) {
    const [pending, setPending] = useState(false)
    const [error, setError] = useState<string | null>(null)

    const start = useCallback(
        async (path: '/execute' | '/tests', body: object) => {
            setPending(true)
            setError(null)
            try {
                return await apiJson<RunResult>(path, { method: 'POST', json: { roomId, ...body } })
            } catch (e) {
                setError(errorMessage(e))
                return null
            } finally {
                setPending(false)
            }
        },
        [roomId]
    )

    const run = useCallback((stdin: string, args: string[]) => start('/execute', { stdin, args }), [start])
    const runTests = useCallback(() => start('/tests', {}), [start])
    const clearError = useCallback(() => setError(null), [])

    return { run, runTests, pending, error, clearError }
}
