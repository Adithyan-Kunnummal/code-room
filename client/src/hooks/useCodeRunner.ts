import { useCallback, useState } from 'react'
import axios from 'axios'
import { getAccessToken } from '../lib/supabase'
import type { RunResult } from '../lib/runResult'

export type RunOutcome = { kind: 'result'; result: RunResult } | { kind: 'error'; message: string }

const LANGUAGE = 'javascript'
const VERSION = '20.11.1'

export function useCodeRunner() {
    const [isRunning, setIsRunning] = useState(false)
    const [outcome, setOutcome] = useState<RunOutcome | null>(null)

    const run = useCallback(async (code: string) => {
        setIsRunning(true)
        setOutcome(null)
        try {
            const response = await axios.post<RunResult>(
                `${import.meta.env.VITE_API_URL}/execute`,
                { language: LANGUAGE, version: VERSION, files: [{ content: code }] },
                { headers: { Authorization: `Bearer ${await getAccessToken()}` }, timeout: 20_000 }
            )
            setOutcome({ kind: 'result', result: response.data })
        } catch (error) {
            let message = 'Execution failed. Please try again.'
            if (axios.isAxiosError(error)) {
                const serverMessage = (error.response?.data as { error?: string } | undefined)?.error
                if (error.response?.status === 429) {
                    const retry = error.response.headers['retry-after']
                    message = `${serverMessage ?? 'Too many runs.'}${retry ? ` Retry in ${retry} s.` : ''}`
                } else if (serverMessage) {
                    message = serverMessage
                } else if (!error.response) {
                    message = 'Could not reach the code runner.'
                }
            }
            setOutcome({ kind: 'error', message })
        } finally {
            setIsRunning(false)
        }
    }, [])

    const clear = useCallback(() => setOutcome(null), [])

    return { run, clear, isRunning, outcome }
}
