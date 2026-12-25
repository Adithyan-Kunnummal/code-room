import { Router, type Request, type Response } from 'express'
import { AccessToken } from 'livekit-server-sdk'
import { z } from 'zod'
import { requireAuth, type VerifyToken } from './auth.ts'
import type { RoomStore } from './roomStore.ts'

export interface HuddleConfig {
    url: string
    apiKey: string
    apiSecret: string
}

/** Voice huddle through a LiveKit SFU. Disabled unless LIVEKIT_* env vars are set. */
export function createHuddleRouter({ verify, store, livekit }: { verify: VerifyToken; store: RoomStore; livekit: HuddleConfig | null }) {
    const router = Router()

    router.post('/huddle/token', requireAuth(verify), async (req: Request, res: Response) => {
        if (!livekit) {
            res.status(503).json({ error: 'Huddles are not enabled on this server.' })
            return
        }
        const parsed = z.object({ roomId: z.uuid() }).safeParse(req.body)
        if (!parsed.success) {
            res.status(400).json({ error: z.prettifyError(parsed.error) })
            return
        }
        const user = req.user!
        const role = await store.getRole(parsed.data.roomId, user.id)
        if (!role) {
            res.status(403).json({ error: 'You are not a member of this room.' })
            return
        }
        const token = new AccessToken(livekit.apiKey, livekit.apiSecret, { identity: user.id, name: user.name, ttl: '2h' })
        token.addGrant({ room: parsed.data.roomId, roomJoin: true, canPublish: true, canSubscribe: true, canPublishData: false })
        res.json({ url: livekit.url, token: await token.toJwt() })
    })

    return router
}
