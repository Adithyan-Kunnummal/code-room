import { useEffect, useState } from 'react'
import { apiJson } from '../lib/api'
import type { Runtime } from '../lib/languages'

export interface TemplateInfo {
    id: string
    title: string
    difficulty: 'easy' | 'medium'
    description: string
    languages: string[]
    testCount: number
}

export interface ServerConfig {
    ai: boolean
    huddle: boolean
    runtimes: Runtime[] | null
    templates: TemplateInfo[]
}

/** Feature flags, installed runtimes and problem templates from the server. */
export function useServerConfig(enabled = true) {
    const [config, setConfig] = useState<ServerConfig>({ ai: false, huddle: false, runtimes: null, templates: [] })

    useEffect(() => {
        if (!enabled) return
        let cancelled = false
        Promise.allSettled([
            apiJson<{ ai: boolean; huddle: boolean }>('/config'),
            apiJson<Runtime[]>('/runtimes'),
            apiJson<TemplateInfo[]>('/templates'),
        ]).then(([flags, runtimes, templates]) => {
            if (cancelled) return
            setConfig({
                ai: flags.status === 'fulfilled' && flags.value.ai,
                huddle: flags.status === 'fulfilled' && flags.value.huddle,
                runtimes: runtimes.status === 'fulfilled' ? runtimes.value : null,
                templates: templates.status === 'fulfilled' ? templates.value : [],
            })
        })
        return () => { cancelled = true }
    }, [enabled])

    return config
}
