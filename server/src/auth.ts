import type { NextFunction, Request, Response } from 'express'

export interface AuthUser {
    id: string
    name: string
}

/** Resolves a Supabase access token to a user, or null if it is invalid. */
export type VerifyToken = (token: string) => Promise<AuthUser | null>

declare module 'express-serve-static-core' {
    interface Request {
        user?: AuthUser
    }
}

export function requireAuth(verify: VerifyToken) {
    return async (req: Request, res: Response, next: NextFunction) => {
        const header = req.headers.authorization ?? ''
        const token = header.startsWith('Bearer ') ? header.slice(7).trim() : ''
        if (!token) {
            res.status(401).json({ error: 'Missing bearer token.' })
            return
        }
        try {
            const user = await verify(token)
            if (!user) {
                res.status(401).json({ error: 'Invalid or expired token.' })
                return
            }
            req.user = user
            next()
        } catch (error) {
            next(error)
        }
    }
}
