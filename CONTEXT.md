# CodeRoom — Project Context

CodeRoom is a real-time collaborative JavaScript code editor. Users create or join a "room" by ID, edit a single shared JavaScript file together with live cursors, run the code on a sandboxed executor, and chat with others in the room.

## Stack

- **client/** — React 19 + TypeScript, Vite 8, Tailwind CSS v4, React Router 7.
  - Editor: CodeMirror 6 (`basicSetup`, `javascript()`, `oneDark`).
  - Collaboration: Yjs + `y-codemirror.next` (`yCollab`) over `y-webrtc` (peer-to-peer).
  - Backend-as-a-service: Supabase (auth, Postgres, Realtime presence + broadcast).
  - Icons: `lucide-react`. HTTP: `axios`.
- **server/** — Express 5 + TypeScript (run via `tsx`/`nodemon`). Thin proxy to a self-hosted Piston code-execution engine.

## Environment variables

Client (`client/.env`):
- `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` — Supabase client.
- `VITE_API_URL` — base URL of the Express server (used for `/execute`).
- `VITE_SIGNALING_SERVER` — optional y-webrtc signaling server; falls back to `wss://signaling.yjs.dev`.

Server (`server/.env`):
- `PORT` (default 3000).
- `SUPABASE_URL`, `SUPABASE_SECRET_KEY` — required by `server/src/lib/supabase.ts` (throws if missing). This client is currently not imported anywhere.
- Piston must be running at `http://localhost:2000` (hardcoded).

## Supabase backend (inferred from client code; schema not in repo)

- Table `rooms`: columns `room_id`, `file_name`, `file_content`. The home page selects all `rooms` rows, so RLS presumably limits results to rooms the user has joined/created.
- RPC `create_room()` → returns new room id.
- RPC `join_room(input_room_id)` → truthy if room exists (likely also records membership).
- Auth: anonymous sign-in plus Google OAuth (PKCE flow).
- Realtime channels: `presence:<roomId>` (presence) and `<roomId>` (chat broadcast).

## Routes (`client/src/App.tsx`)

- `/` → `Home`
- `/room/:roomId` → `Editor`
- `/chat` → `ChatPage` (leftover test route; renders without the required `roomID` prop)

All routes are wrapped in `AuthContextProvider`; `BrowserRouter` is in `main.tsx`.

## What is implemented

### Auth — `client/src/context/AuthContext.tsx`
- On load: reuse an existing session, otherwise `signInAnonymously()`.
- Anonymous users get a random name `Anonymous<0-999>` stored in `user_metadata.name`.
- `handleLogin`: Google OAuth, redirecting back to the current URL.
- `handleLogout`: signs out, then immediately signs in anonymously again with a new name.
- Exposes `session`, `user`, `loading`, `setLoading`, `handleLogin`, `handleLogout` via the `UserAuth()` hook.

### Home — `client/src/components/Home.tsx`
- Shows current user name and a Google sign-in / sign-out button.
- Join a room by ID (input + Enter or button) via `join_room` RPC, then navigates to `/room/:id`.
- Dropdown of previously joined rooms (from `rooms` table).
- Create a new room via `create_room` RPC.

### Editor — `client/src/components/editor/Editor.tsx`
- Per room: creates a `Y.Doc`, a `WebrtcProvider` named after the room ID, a `Y.Text('codemirror')`, and a CodeMirror view bound with `yCollab` (shared undo manager).
- Awareness: each user publishes name + random cursor color; the footer lists online users from awareness states.
- Initial content: a Supabase presence channel `presence:<roomId>` checks member count; if the user is alone (count === 1), `loadInitialContent()` loads `file_name` and `file_content` from `rooms` and inserts content into the empty Y.Text. Guarded by `hasLoadedInitialContent` to avoid double-loading. Note: `file_name` is only loaded in this path, so later joiners don't get the file name.
- Auto-save: Y.Text observer debounces a save 10 s after the last change (`client/src/utils/timer.ts`, a single module-level timer). Manual Save button also available. Saves `file_content` to `rooms`.
- Run: posts `{ language: "javascript", version: "20.11.1", files: [{ content }] }` to `${VITE_API_URL}/execute`; shows the returned output in the Output panel.
- Copy room ID to clipboard, rename file (modal, updates `rooms.file_name`), download file as `<name>.js`.
- Layout: header (`EditorHeader.tsx`), editor pane, right column with Output (top) and Chat (bottom), footer (`EditorFooter.tsx`) with online users.

### Chat — `client/src/components/chat/`, `client/src/hooks/`
- Adapted from the Supabase UI "realtime chat" block.
- `useRealtimeChat`: subscribes to a Supabase broadcast channel named after the room; `sendMessage` appends locally and broadcasts `{ id, content, user.name, createdAt }`.
- `RealtimeChat`: merges/dedupes/sorts messages, auto-scrolls (`useChatScroll`), input + send button.
- `ChatMessageItem`: message bubble with sender name and time header when sender changes.
- Messages are ephemeral (not persisted; lost on reload; late joiners see no history).

### Server — `server/src/app.ts`
- `GET /` → "Hello World!"
- `POST /execute` → forwards body to Piston `http://localhost:2000/api/v2/execute`, returns only `run.stdout` (stderr/compile errors are dropped). 502 on failure.
- CORS open to all origins.

## Known issues / loose ends

- `ChatMessage.tsx` and `RealtimeChat.tsx` build classNames as `"..." + cond ? a : b`. Operator precedence makes this always take the first branch, so conditional styling (own-message alignment, input width) is broken. Several classes (`bg-primary`, `text-foreground`, `animate-in`, etc.) come from shadcn and are not defined in this Tailwind setup.
- `/chat` route renders `ChatPage` without `roomID`.
- Chat and awareness identify users by display name, so two users with the same name collide (own-message detection, footer `key`).
- File renames are not synced to other peers live.
- Only JavaScript is supported (language and version hardcoded).
- Execution output shows stdout only; runtime errors appear as empty output.
- `server/src/lib/supabase.ts` is unused; server has no auth on `/execute`, no rate limiting, no request validation.
- Unused client deps: `y-websocket`, `@y/y`, `dotenv`, `tailwind`.
- No tests, no DB schema/migrations in repo.

## Running locally

```sh
# Piston on localhost:2000 (e.g. via Docker), with node 20.11.1 installed
cd server && npm install && npm run dev
cd client && npm install && npm run dev
```
