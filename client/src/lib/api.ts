import { getAccessToken } from './supabase'

export const API_URL: string = import.meta.env.VITE_API_URL ?? 'http://localhost:3000'

export class ApiError extends Error {
    readonly status: number
    constructor(status: number, message: string) {
        super(message)
        this.status = status
    }
}

/** Authenticated request to the Express server. Throws ApiError with a readable message. */
export async function apiFetch(path: string, init: RequestInit & { json?: unknown } = {}): Promise<Response> {
    const { json, headers, ...rest } = init
    let response: Response
    try {
        response = await fetch(`${API_URL}${path}`, {
            ...rest,
            headers: {
                Authorization: `Bearer ${await getAccessToken()}`,
                ...(json !== undefined ? { 'Content-Type': 'application/json' } : {}),
                ...headers,
            },
            ...(json !== undefined ? { body: JSON.stringify(json) } : {}),
        })
    } catch (error) {
        if ((error as Error).name === 'AbortError') throw error
        throw new ApiError(0, 'Could not reach the server.')
    }
    if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { error?: string } | null
        let message = body?.error ?? `Request failed (${response.status}).`
        const retry = response.headers.get('retry-after')
        if (response.status === 429 && retry) message += ` Retry in ${retry} s.`
        throw new ApiError(response.status, message)
    }
    return response
}

export async function apiJson<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
    return (await apiFetch(path, init)).json() as Promise<T>
}

export function errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : 'Something went wrong.'
}
