import type { User } from '@supabase/supabase-js'

const ADJECTIVES = [
    'Quiet', 'Brave', 'Clever', 'Gentle', 'Swift', 'Lucky', 'Calm', 'Bold', 'Witty', 'Bright',
    'Sunny', 'Mellow', 'Nimble', 'Jolly', 'Keen', 'Proud', 'Silly', 'Steady', 'Cosmic', 'Fuzzy',
]
const ANIMALS = [
    'Otter', 'Panda', 'Falcon', 'Fox', 'Koala', 'Badger', 'Heron', 'Lynx', 'Moose', 'Gecko',
    'Walrus', 'Raven', 'Tiger', 'Yak', 'Narwhal', 'Puffin', 'Beaver', 'Llama', 'Owl', 'Seal',
]

const pick = <T,>(list: T[]) => list[Math.floor(Math.random() * list.length)]!

/** e.g. "Quiet Otter 42": 20 * 20 * 100 = 40,000 combinations. */
export function randomGuestName(): string {
    return `${pick(ADJECTIVES)} ${pick(ANIMALS)} ${Math.floor(Math.random() * 100)}`
}

export function displayName(user: User | null | undefined): string {
    if (!user) return ''
    const meta = user.user_metadata ?? {}
    if (user.is_anonymous) return meta.name ?? ''
    return meta.full_name ?? meta.name ?? user.email ?? 'User'
}
