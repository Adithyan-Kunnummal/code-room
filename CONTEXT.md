# CodeRoom — Project Context

CodeRoom is a real-time collaborative JavaScript code editor. Users create or join a room by ID or invite link, edit one shared file with live cursors, run it on a sandboxed executor (Piston), and chat with others in the room. SPEC.md Part A (fixes) is implemented; Part B (features) is not.

## Stack

- **client/**: React 19 + TypeScript, Vite 8, Tailwind CSS v4 (theme tokens in `src/style.css`), React Router 7, CodeMirror 6, Yjs + `y-codemirror.next`, `@hocuspocus/provider`, `react-resizable-panels`, Supabase JS (auth, RPCs, chat broadcast). Tests: Vitest (+ Testing Library, jsdom), Playwright e2e in `client/e2e`.
- **server/**: Express 5 + TypeScript (`tsx` in dev, `tsc` build). Hosts the Hocuspocus Yjs sync server on `ws /collab` and the `POST /execute` proxy to Piston. zod, helmet, express-rate-limit, p-limit, pino. Tests: Vitest + supertest + a real Hocuspocus provider.
- **supabase/**: migrations, seed and local config.
- **CI**: `.github/workflows/ci.yml`.

## Environment variables

Client (`client/.env`, see `.env.example`): `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_API_URL`, `VITE_COLLAB_URL`.

Server (`server/.env`, validated by `src/env.ts`): `PORT`, `PISTON_URL`, `CORS_ORIGINS`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `LOG_LEVEL`.

## Database (`supabase/migrations/20261212000000_rooms_and_members.sql`)

- `rooms(room_id uuid, name, file_name, language, ydoc_state bytea, file_content, owner_id, created_at, updated_at)`
- `room_members(room_id, user_id, role owner|editor|viewer, joined_at)`
- RLS: members read rooms; owners/editors update; users read their own memberships.
- RPCs: `create_room()` → uuid (owner membership), `join_room(text)` → boolean (editor membership; false for malformed or unknown ids).

## How it works

### Collaboration (`server/src/collab.ts`, `client/src/hooks/useCollabEditor.ts`)
- Document name = room id. `onAuthenticate` verifies the Supabase access token and membership (viewers read-only); WebSocket upgrades are limited to `CORS_ORIGINS`.
- `onLoadDocument` applies `rooms.ydoc_state`; legacy rooms with only `file_content` are migrated once. Every client gets state from the server, so there is no first-user election.
- `onStoreDocument` (debounce 2 s, max 10 s, immediately when the last client leaves, and on shutdown) writes `ydoc_state`, `file_content` and `file_name`, then broadcasts `{type:'saved'}` or `{type:'save-error'}`. Clients send `{type:'save'}` for Ctrl+S / Save.
- Shared types: `Y.Text('codemirror')` and `Y.Map('meta')` (`fileName`).
- Awareness: `{ id, name, color, colorLight }`. The color comes from the user id. The footer dedupes by user id and shows the tab count.
- Header shows connection status (Connecting / Connected / Reconnecting / Offline) and save state.

### Run (`server/src/execute.ts`, `client/src/hooks/useCodeRunner.ts`)
- Bearer token required. Per-user limits of 10/min and 200/day, and at most 4 concurrent runs.
- The language must be in the allowlist (currently only `javascript`) and the version must be installed in Piston (runtimes are cached for 10 min). Sandbox limits are set by the server.
- Returns `{ stdout, stderr, output, exitCode, signal, compile?, durationMs }`. The Output panel shows stderr in red, a status line, "No output", and has a Clear button.

### Auth (`client/src/context/AuthContext.tsx`)
- Guests sign in anonymously with a generated name ("Quiet Otter 42"). Google sign-in links the identity to the same user (`linkIdentity`), so the guest keeps their rooms. It falls back to `signInWithOAuth` if the identity belongs to another account. Errors show inline.

### UI
- `/` Home: join by id (UUID check), previous rooms, create room, toasts on error.
- `/room/:id` Editor: calls `join_room` on mount, shows "Room not found" or "No access", a loading overlay until synced, resizable panels (stacked under 900 px), invite link copy, and a validated rename modal.
- Unknown routes redirect to `/`.
- Chat: Supabase broadcast channel `chat:<roomId>`, messages keyed by user id, not persisted.

## Not done / follow-ups

- Part B features (multi-language, persisted chat, version history, AI, roles UI, ...).
- Merging memberships when Google sign-in falls back to a different existing account (A-9 "offer to merge").
- Hosted DB: reconcile with `supabase db pull` before pushing the migration. Regenerate `client/src/lib/database.types.ts` from the real schema.
- The e2e suite has not run yet (it needs Docker + Supabase CLI); CI runs it on `main`.
- Chat channels are public broadcast (anyone with a room id could listen); B-2 moves chat behind RLS.
