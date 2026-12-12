# CodeRoom: Fix & Feature Spec

Status: draft · Scope: specification only (nothing in this document is implemented yet)
Baseline: `main` @ `e4e7a0f` ("implemented basic chat")

This spec has two parts:

1. **Fixes** (Part A): everything broken or loose in the current code, each verified against the source, with the approach and acceptance criteria.
2. **Features** (Part B): proposed additions that would make CodeRoom stand out as a portfolio project, prioritized with rough effort.

Effort scale: **S** = under half a day, **M** = 1 to 2 days, **L** = 3 to 5 days, **XL** = a week or more.

---

## How the issues were verified

- Read every file in `client/src` and `server/src`.
- Installed dependencies and ran `tsc -b` and `eslint .` in `client/`, and `tsc --noEmit` in `server/`.
- Results:
  - **Client build fails.** `npm run build` runs `tsc -b`, which reports 2 errors:
    - `src/App.tsx(14,41): TS2741 Property 'roomID' is missing` (the `/chat` route)
    - `src/main.tsx(1,1): TS6133 'StrictMode' is declared but its value is never read`
  - **Lint fails** with 3 errors and 3 warnings (details in A-10).
  - **`npm ci` fails** in `client/` because `package-lock.json` is out of sync with `package.json` (`Missing: @emnapi/runtime@1.11.3 from lock file`).
  - Server type-checks cleanly.

Line numbers below refer to `e4e7a0f`. (The line numbers in the original issue notes, `ChatMessage.tsx:390` and `RealtimeChat.tsx:543`, don't exist: those files are 38 and 134 lines long. The real locations are listed in A-1.)

---

# Part A: Fixes

Priority: **P0** = broken for users or blocks the build, **P1** = wrong behavior in common cases, **P2** = hygiene / hardening.

| ID | Issue | Priority | Effort |
|----|-------|----------|--------|
| A-1 | Chat className precedence bug | P0 | S |
| A-2 | Undefined shadcn classes in chat | P0 | S |
| A-3 | Client build broken (`/chat` route, unused `StrictMode`) | P0 | S |
| A-4 | Initial-load election is racy: duplicated or missing content | P0 | M |
| A-5 | File name missing for later joiners, renames not live | P1 | S |
| A-6 | Run hides stderr, compile errors and exit codes | P0 | S |
| A-7 | Users identified by display name | P1 | S |
| A-8 | Autosave loses the last edits and can't save an empty file | P1 | S |
| A-9 | Anonymous user's rooms vanish after Google sign-in | P1 | S |
| A-10 | Lint errors and React hook warnings | P2 | S |
| A-11 | Unused and wrong dependencies, out-of-sync lockfile | P2 | S |
| A-12 | Server: env not loaded, hardcoded Piston URL, no validation/auth/rate limiting | P1 | M |
| A-13 | Room access not enforced on direct URL, no error UI | P1 | S |
| A-14 | Collaboration transport: public signaling, no TURN, no encryption | P1 | M |
| A-15 | No schema/migrations in repo | P1 | M |
| A-16 | Small UI loose ends | P2 | S |
| A-17 | No tests or CI | P2 | M |

---

### A-1. Chat className precedence bug (P0, S)

**Verified in:**
- `client/src/components/chat/ChatMessage.tsx:12`: `"max-w-[75%] w-fit flex flex-col gap-1" + isOwnMessage ? "items-end" : ""`
- `client/src/components/chat/ChatMessage.tsx:16`: `"flex items-center gap-2 text-xs px-3" + isOwnMessage ? '...' : ""`
- `client/src/components/chat/ChatMessage.tsx:29`: `'py-2 px-3 rounded-xl text-sm w-fit' + isOwnMessage ? '...' : '...'`
- `client/src/components/chat/RealtimeChat.tsx:113-115`: `'text-white rounded-full ...' + isConnected && newMessage.trim() ? '...' : 'w-full'`

**What actually happens:** `+` binds tighter than `?:`, so each expression is `("base" + cond) ? a : b`. The left side is always a non-empty string, so it always picks `a`, and **the base classes are thrown away entirely**. For example, line 12 always renders just `className="items-end"`, so bubbles lose `max-w-[75%]`, `flex` and `gap-1`; line 16 reverses every header (not just your own); and line 29 always applies the undefined `bg-primary` classes. In `RealtimeChat.tsx` the expression parses as `(("..." + isConnected) && newMessage.trim()) ? narrow : "w-full"`: the width toggle happens to depend on the typed text, but the input always loses `text-white rounded-full bg-black` and ignores `isConnected`.

**Approach:**
- Add a tiny `cn()` helper (`client/src/lib/cn.ts`), either `clsx` + `tailwind-merge` or a 3-line join of truthy strings.
- Rewrite all four expressions as `cn("base classes", cond && "a", !cond && "b")`.
- The current ESLint setup does not flag this pattern (verified: `eslint .` reports nothing on these lines), so keep all conditional classes in `cn()` calls and cover own vs. other message rendering with a component test (A-17).

**Acceptance criteria:**
- Own messages are right-aligned with the header on the right; others' are left-aligned.
- Bubbles cap at 75% width.
- The input keeps its rounded black style and shrinks only when the send button shows.
- `grep -nE '" ?\+ ?[a-zA-Z]+ ?\?' client/src` finds nothing.

### A-2. Undefined shadcn classes in chat (P0, S)

**Verified:** the chat was copied from the Supabase UI block, which assumes shadcn theme tokens. None of these exist in `client/src/style.css` (it only has `@import "tailwindcss"`): `bg-background`, `text-foreground`, `text-foreground/50`, `text-muted-foreground`, `bg-primary`, `text-primary-foreground`, `bg-muted`, and the `tw-animate-css` utilities `animate-in`, `fade-in`, `slide-in-from-bottom-4`, `slide-in-from-right-4`. Both files also start with `'use client'`, a Next.js directive that does nothing in Vite.

**Approach:**
- Define the app palette once as Tailwind v4 theme tokens in `style.css` (`@theme { --color-surface: #30312F; --color-panel: #2E392F; --color-accent: #40513B; --color-muted: #8A9B8C; ... }`) and use them everywhere, replacing the hex literals repeated across `Home`, `Editor`, `EditorHeader`, `EditorFooter`.
- Map the chat to those tokens (own bubble: `bg-accent`, others: `bg-panel`, timestamps: `text-muted`).
- For the animations, either add `tw-animate-css` (`@import "tw-animate-css"`) or remove the classes.
- Delete the `'use client'` lines.
- Remove the wrapper in `Editor.tsx:360` (`p-4 font-mono whitespace-pre-wrap overflow-auto`), which creates a second scroll container around the chat's own scroller and puts chat text in monospace.

**Acceptance criteria:** no class in `client/src` resolves to nothing (spot-check in DevTools); the chat has one scrollbar; the chat uses the same palette as the rest of the app.

### A-3. Client build broken (P0, S)

**Verified:** `tsc -b` fails with the two errors listed above.

**Approach:**
- Remove the `/chat` route and its import from `App.tsx`. `ChatPage` is only a wrapper that reads the user name; have `Editor` render `RealtimeChat` directly (it is imported there as `Chat` from `ChatPage`).
- In `main.tsx`, either wrap `<App/>` in `<StrictMode>` (recommended, to surface effect bugs) or remove the import. If StrictMode is enabled, confirm the Editor setup effect survives double-invocation (it should, since cleanup destroys the view, provider and doc).
- Import `BrowserRouter` from `react-router-dom` like the rest of the app (`main.tsx:3` imports from `react-router`, which isn't a declared dependency).
- Add a catch-all `*` route that redirects to `/`.

**Acceptance criteria:** `npm run build` succeeds; visiting `/chat` or any unknown path lands on Home.

### A-4. Initial-load election is racy (P0, M)

This is the most serious data bug and the root cause behind A-5.

**Verified in `Editor.tsx:110-147` and `:196-221`.** The first user is elected by Supabase presence (`memberCount === 1`), and that user inserts `rooms.file_content` as plain text into the shared `Y.Text`. Problems:

1. **Duplicated content.** If two people open the room at nearly the same moment, each can receive a presence `sync` where only they are present, so both insert the saved text. Yjs merges both inserts when WebRTC connects, and the file appears twice. The next autosave persists the duplicate.
2. **Empty editor.** Presence and WebRTC are separate networks. A later joiner who sees `memberCount > 1` never loads from the DB and waits for a peer. If the WebRTC connection fails (no TURN, see A-14) or the signaling server is down, they see an empty file forever.
3. **Every `sync` event re-runs the check**, and the effect re-subscribes whenever the `user` object identity changes (for example after `updateUser` or a token refresh).

**Approach (recommended): persist Yjs state, not plain text.**
- Add a `rooms.ydoc_state bytea` column (or a `room_snapshots` table, which also enables version history in B-4).
- Save with `Y.encodeStateAsUpdate(ydoc)` and load with `Y.applyUpdate(ydoc, state)`.
- **Every client applies the stored state on join, unconditionally.** Applying the same Yjs update twice is idempotent, so there is no election and no presence check needed for loading, and duplicates are impossible.
- Keep writing `file_content` as plain text alongside it, for download, previews, and back-compat. One-time migration: for rooms with `file_content` but no `ydoc_state`, build a doc server-side (or on the first client) with the text and store its state, using a fixed client ID so concurrent migrations produce the same update.
- Remove `hasLoadedInitialContent` and the presence-based loading. Keep presence only if it is still used for something else (it can be dropped: awareness already gives the online list).

**Alternative (lighter, less robust):** keep text persistence but wait for `provider.on('synced')` with a timeout before deciding, and use a DB-side lock (`select ... for update` RPC) to elect one loader. Not recommended: it narrows the race instead of removing it.

**Acceptance criteria:**
- Opening the same room in 2 to 5 tabs simultaneously (script with Playwright) never duplicates content.
- A single user opening a saved room with WebRTC blocked still sees the saved content.
- Reload after edits shows the latest saved content.

### A-5. File name missing for later joiners, renames not live (P1, S)

**Verified:** `file_name` is only fetched inside `loadInitialContent()` (`Editor.tsx:113-123`), which runs only for the elected first user. `handleRenameFile` (`:273-285`) updates the DB and local state only.

**Approach:**
- Store room metadata in a shared `Y.Map('meta')` (`fileName`, later `language`). Observe it to drive the `fileName` state. Renaming sets `meta.set('fileName', name)` and persists to `rooms.file_name`.
- Independently of Yjs, always fetch `file_name` on mount, so it shows even before peers connect.
- Validate names: trim, strip a trailing `.js` (or the active language's extension) so `foo.js` doesn't become `foo.js.js`, limit length, disallow `/ \ : * ? " < > |`.
- Rename modal: Enter submits, Escape closes, focus the input on open, Save disabled when unchanged or invalid.

**Acceptance criteria:** a user joining after the first sees the file name immediately; a rename in one tab appears in all other tabs within about a second, without reload.

### A-6. Run hides errors (P0, S)

**Verified:** `server/src/app.ts:22` sends only `data.data.run.stdout` as text. A `throw`, a syntax error, or `console.error` shows as an empty Output panel. The client also gets no exit code, signal (for example `SIGKILL` on timeout), or compile stage.

**Approach:**
- Server returns JSON: `{ stdout, stderr, output, exitCode, signal, compile?: { stdout, stderr, code }, durationMs }`, mapped from Piston's `run` and `compile` objects.
- Client renders stdout normally, stderr in red, and a status line such as `Exited with code 1 · 43 ms` or `Killed (SIGKILL): time limit exceeded`. Show "No output" explicitly when both streams are empty and the exit code is 0.
- Pass through Piston's error message (it returns 400 with `{ message }` for an unknown language/version) instead of the generic "Execution failed".
- Add a Clear button, and auto-scroll the Output panel.

**Acceptance criteria:** `throw new Error("x")` shows the stack trace in red with a non-zero exit code; `while(true){}` shows a timeout status; `console.log(1); console.error(2)` shows both, distinguishable.

### A-7. Users identified by display name (P1, S)

**Verified:**
- `RealtimeChat.tsx:102` decides own messages with `message.user.name === username`, and `:93` groups headers by name.
- `EditorFooter.tsx:19` uses the name as the React `key`.
- `Editor.tsx:150-156` reduces awareness states to names only.
- `AuthContext.tsx:21-23` picks anonymous names from only 1,000 values, so a collision is likely once about 40 people have used the app (birthday bound).

**Approach:**
- Chat payload becomes `{ id, content, createdAt, user: { id: user.id, name } }`. Own-message and header grouping compare `user.id`.
- Awareness publishes `{ id: user.id, name, color }`. The footer list is built from `awareness.getStates()` entries keyed by awareness client ID, deduped by `user.id` (the same person in two tabs shows once, with a "2 tabs" hint if wanted).
- Anonymous names: use an adjective + animal generator (for example "Quiet Otter") plus a short suffix, to make collisions rare and names friendlier. Let users edit their display name (B-9).
- Once chat is persisted (B-2), the server should stamp `user_id` from the JWT so it can't be spoofed.

**Acceptance criteria:** two users with identical names each see only their own messages on the right; the footer shows both without React key warnings.

### A-8. Autosave loses the last edits and can't save an empty file (P1, S)

**Verified:**
- `Editor.tsx:181`: unmount calls `stopTimer()`, which cancels the pending save. Edit, then leave the room or close the tab within 10 s, and those edits are lost if you were the last one in the room.
- `Editor.tsx:248`: `if (!yTextRef.current?.toString()) return`. Deleting all content is never saved, and the old content comes back on reload.
- `client/src/utils/timer.ts` keeps one module-level timer shared by all callers.
- Every connected client autosaves the same document, so N users produce N writes per change burst.
- `handleSave` has no error UI; failures only go to the console.

**Approach:**
- Replace `timer.ts` with a `useDebouncedSave` hook that owns its own timer and exposes `flush()`.
- Flush on unmount, on `visibilitychange` to hidden, and on `pagehide`. Use `fetch(..., { keepalive: true })` for the unload case, or a Supabase RPC.
- Allow saving an empty document (the guard should check "doc loaded", not "doc non-empty").
- Only one client needs to save: pick the peer with the lowest awareness client ID as the saver, with every client saving on leave as a fallback. With Yjs-state persistence (A-4), concurrent saves are safe anyway, so this is an optimization.
- Show save state in the header: "Saved", "Saving…", "Unsaved changes", "Save failed – retry".
- Add a Ctrl/Cmd+S keybinding to the editor.

**Acceptance criteria:** type, then navigate home within 1 s, reload the room: the edit is there. Select all + delete, wait, reload: the file is empty.

### A-9. Anonymous user's rooms vanish after Google sign-in (P1, S)

**Verified:** `AuthContext.tsx:86-101` calls `signInWithOAuth` while an anonymous session exists. That creates (or switches to) a different user, so rooms created or joined anonymously disappear from the Home list (assuming RLS scopes `rooms` to members, which A-15 should confirm).

**Approach:**
- For an anonymous user, call `supabase.auth.linkIdentity({ provider: 'google' })` to upgrade the same user ID (requires enabling manual linking in Supabase Auth settings). Fall back to `signInWithOAuth` if the Google identity already belongs to another account, and in that case offer to merge memberships via an RPC.
- Wait for the name update before setting the session: in `checkSession`, `setSession(data.session)` runs with a session whose metadata has no name yet (`:55-59`); rely on `onAuthStateChange` (`USER_UPDATED`) or set the session from `updateUser`'s result.
- For Google users, fall back to `user_metadata.full_name` if `name` is missing.
- Replace `alert()` with an inline error.

**Acceptance criteria:** create a room anonymously, sign in with Google: the room is still in "Join previous room".

### A-10. Lint errors and React hook warnings (P2, S)

**Verified `eslint .` output:**
- `Home.tsx:18`: setState in effect (`react-hooks/set-state-in-effect`). Derive `username` from `session` directly instead of copying it into state.
- `UseRealtimeChat.tsx:43`: setState in effect. Keep the channel in a `useRef`.
- `UseRealtimeChat.tsx:48`: unnecessary `supabase` dependency, and `username` doesn't need to re-create the channel.
- `Editor.tsx:183, :221`: missing deps `autoSaveObserver`, `loadInitialContent`. These disappear with the A-4 and A-8 refactors; move the functions into the effects or into hooks.
- `main.tsx:1`: unused `StrictMode` (A-3).

Also: `Editor.tsx` (409 lines) mixes Yjs setup, persistence, execution and UI. Split into `useCollabEditor(roomId)`, `useRoomPersistence`, `useCodeRunner`, plus `RenameFileModal` and `OutputPanel` components.

**Acceptance criteria:** `npm run lint` passes with zero errors and zero warnings, and CI enforces it (A-17).

### A-11. Unused and wrong dependencies (P2, S)

**Verified:**
- `y-websocket`, `@y/y` (a v14 release candidate, a separate package from `yjs`), and `dotenv` are never imported in `client/src`.
- **`tailwind` is not Tailwind CSS.** It is an unrelated, deprecated, AGPL-3.0 package (`tailwind@4.0.0`) that pulls in old `amqplib`, `body-parser`, `ajv` and others (`npm` warns `EBADENGINE amqplib@0.5.2 requires node <=9`). Remove it.
- `@tailwindcss/vite` is a build tool and belongs in `devDependencies`, along with `tailwindcss`.
- `lib0` is imported directly (`Editor.tsx:5`) but not declared. Declare it, or use `Math.random`.
- `react-router` is imported directly (`main.tsx:3`) but not declared (A-3).
- `client/package-lock.json` is out of sync, so `npm ci` fails. Regenerate it after the dependency changes.
- `server/src/lib/supabase.ts` is not imported anywhere. Either delete it, or keep it for A-12 (verifying JWTs) / B-2 (server-stamped chat).
- `client/index.html` references `/favicon.svg`, which doesn't exist in `public/` (404), and the page title is `client`.

**Acceptance criteria:** `npm ci` works in both packages; `npx depcheck` reports no unused dependencies; there is no 404 for the favicon; the tab title is "CodeRoom".

### A-12. Server hardening (P1, M)

**Verified in `server/src/app.ts`:**
- `dotenv.config()` is only called in the unused `lib/supabase.ts`, so `server/.env` is never loaded: `PORT` from `.env` is ignored.
- The Piston URL is hardcoded (`:18`).
- `req.body` is forwarded to Piston as-is. A client can choose any installed language, send many files, and set Piston's own limits (`run_timeout`, `run_memory_limit`, `compile_timeout`) up to the server maximums.
- `/execute` needs no auth, has no rate limit, and CORS allows every origin. Anyone can use the server as a free code runner.
- No request size limit beyond the Express default, no timeout on the axios call, and no graceful shutdown.

**Approach:**
- Load env at startup (`import 'dotenv/config'` in `app.ts`, or `node --env-file`). Validate env with `zod`: `PORT`, `PISTON_URL`, `CORS_ORIGINS`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY` (or the JWT secret / JWKS URL).
- Validate the request with `zod`: `language` from an allowlist, `version` from Piston's `/api/v2/runtimes` (cached), `files` limited to 1 to 10 files and 100 KB total, optional `stdin` up to 10 KB. **Set limits server-side** (`run_timeout: 3000`, `run_memory_limit`, `compile_timeout`) and ignore client values.
- Auth: require `Authorization: Bearer <supabase access token>` and verify it (`supabase.auth.getUser(token)` or local JWT verification against the project JWKS). Optionally check room membership.
- Rate limiting: `express-rate-limit` keyed by user ID (fallback IP), for example 10 runs/min and 200/day, returning 429 with `Retry-After`. The client shows a friendly message.
- Concurrency cap: a queue (for example `p-limit`) so Piston isn't flooded.
- CORS: allowlist from `CORS_ORIGINS`. Add `helmet`.
- `axios` timeout about 10 s. `GET /health` checks Piston reachability; drop the "Hello World" route.
- Structured logs (`pino`) with request ID, user ID, language, duration and exit code, never the code itself.

**Acceptance criteria:**
- Request without a token → 401.
- Eleventh run in a minute → 429.
- `run_timeout: 999999` in the body is ignored.
- Unknown language → 400 with a clear message.
- The server reads `PORT` from `.env`.

### A-13. Room access and error UI (P1, S)

**Verified:**
- `Home.tsx` calls `join_room` before navigating, but visiting `/room/<id>` directly (shared link, refresh) skips it. Membership isn't recorded, and a nonexistent ID opens an empty editor that silently fails to save.
- Join and create errors only go to `console.log` (`Home.tsx:32, :36, :50`).
- Room IDs are typed by hand with no format check.

**Approach:**
- `Editor` calls `join_room(roomId)` on mount. If it returns false, show a "Room not found" screen with a link home.
- Add a toast/inline error component for join, create, save, rename and run failures.
- Wait for `AuthContext.loading` before calling RPCs, so the first paint doesn't race anonymous sign-in.
- Add a "Copy invite link" button next to "Copy room ID" (copies the full URL).
- Show a loading state for the editor until the initial document is applied.

**Acceptance criteria:** an invalid room URL shows "Room not found"; opening a shared link adds the room to the visitor's previous-rooms list.

### A-14. Collaboration transport (P1, M)

**Verified in `Editor.tsx:29-31, :80-82`:**
- With no `VITE_SIGNALING_SERVER`, the app depends on the public `wss://signaling.yjs.dev`, a best-effort demo server whose availability is a recurring question on the Yjs forum.
- No ICE/TURN servers are configured, so peers behind symmetric NAT or corporate networks never connect, and editing silently stops syncing (combined with A-4, they can see an empty file).
- The WebRTC room name is the room ID and no `password` is set, so anyone who knows or guesses an ID can join the document without passing Supabase membership checks.
- There is no connection indicator.

**Approach (pick one):**
1. **Keep WebRTC, harden it:** self-host the y-webrtc signaling server (the `y-webrtc` package ships `bin/server.js`; deploy on Fly/Render), add STUN plus a TURN service (for example Cloudflare TURN or a coturn box) through `peerOpts.config.iceServers`, set `password` to a per-room secret returned by `join_room` (enables y-webrtc's end-to-end encryption), and show a connection badge from `provider.on('status')` / peer count.
2. **Recommended for a portfolio: move to a server-authoritative provider.** Run a `y-websocket` (or Hocuspocus) server alongside Express. It authenticates the Supabase JWT on connect, checks room membership, persists the Yjs state to Postgres (which fixes A-4 and A-8 at the source), and needs no TURN. Awareness keeps working the same. This is a stronger architecture story ("authoritative sync server with auth and persistence") and makes B-1, B-4 and B-6 easier.

**Acceptance criteria:** two browsers on different networks (one on mobile hotspot) sync edits and cursors; a user who isn't a member can't join the document; the header shows Connected / Reconnecting / Offline.

### A-15. Schema and migrations in the repo (P1, M)

**Verified:** there is no SQL in the repo. `rooms`, `create_room`, `join_room` and the RLS policies only exist in the Supabase dashboard, so the project can't be reproduced or reviewed.

**Approach:**
- `supabase init` and `supabase db pull` to capture the current schema into `supabase/migrations/`.
- Make the schema explicit. Proposed target:
  - `rooms(id uuid pk, name text, file_name text, language text default 'javascript', ydoc_state bytea, file_content text, owner_id uuid, created_at, updated_at)`
  - `room_members(room_id, user_id, role text check (role in ('owner','editor','viewer')), joined_at, pk(room_id, user_id))`
  - RLS: a user can select a room only if they are in `room_members`; update content requires `owner` or `editor`.
  - `create_room()` inserts the room and an owner membership; `join_room(id)` inserts an editor membership if the room exists (`security definer`, `set search_path = ''`).
- Commit `supabase/seed.sql`, generate types with `supabase gen types typescript` into `client/src/lib/database.types.ts`, and pass them to `createClient<Database>()` so table and column names are type-checked.
- Document `supabase start` for local development in the README.

**Acceptance criteria:** `supabase db reset` on a fresh machine produces a working backend; the client compiles against generated types.

### A-16. Small UI loose ends (P2, S)

- Download always uses `.js`, including when the name already ends in `.js` (fixed by A-5 validation; make the extension follow the language once B-1 lands).
- The Output panel is not cleared between runs while running; show a spinner or "Running…" in the panel.
- The empty left rail (`Editor.tsx:318`) is a placeholder; either remove it or use it for the file tree (B-1).
- Layout is fixed-width (`w-[350px]`) and breaks on small screens. Make panels resizable (for example `react-resizable-panels`) and collapse the side column under about 900 px.
- Add `aria-label`s to icon-only buttons (copy, rename, close).

### A-17. Tests and CI (P2, M)

**Verified:** no tests, no CI workflow.

**Approach:**
- **Unit (Vitest):** `cn()`, file-name validation, chat merge/dedupe/sort, the run-result formatter.
- **Server (Vitest + supertest):** `/execute` validation, auth, rate limit, Piston mocked with `nock` or `msw`.
- **Collab logic:** two `Y.Doc`s wired together in memory to test "load + concurrent join never duplicates" (A-4) and meta map sync (A-5).
- **E2E (Playwright):** two browser contexts in one room: type in one, see it in the other; chat; rename; run code showing stderr.
- **GitHub Actions:** `npm ci`, lint, typecheck, unit tests on every PR; E2E against `supabase start` + Piston in Docker on main.

---

## Suggested fix order

1. **Quick wins (one PR, about a day):** A-1, A-2, A-3, A-10, A-11, A-6. The build goes green, chat looks right, and errors show.
2. **Data correctness (about 2 to 3 days):** A-15 first (so schema changes are tracked), then A-4, A-5, A-8, A-7.
3. **Security and access (about 2 to 3 days):** A-12, A-13, A-9, A-14.
4. **Quality:** A-16, A-17 (start the unit tests alongside step 2).

---

# Part B: Feature proposals

Ranked by how much they impress per day of effort. "Depends on" lists the fixes that should land first.

| ID | Feature | Impact | Effort | Depends on |
|----|---------|--------|--------|------------|
| B-1 | Multi-language support | High | M | A-6, A-12 |
| B-2 | Persisted chat history | High | S–M | A-7, A-15 |
| B-3 | Shared run output, stdin, and run history | High | M | A-6 |
| B-4 | Version history and time travel | Very high | L | A-4 |
| B-5 | AI pair programmer in the room | Very high | L | A-12 |
| B-6 | Room roles and permissions | High | M | A-15, A-14 |
| B-7 | Multi-file projects with a file tree | Very high | L–XL | A-4, B-1 |
| B-8 | Follow mode, presence avatars, and line comments | Medium | M | A-7 |
| B-9 | Profiles, room names, and a dashboard | Medium | M | A-15 |
| B-10 | Sandbox hardening and observability | High (for reviewers) | M | A-12 |
| B-11 | Editor quality-of-life | Medium | S–M | none |
| B-12 | Voice/video huddle | Medium | L | A-14 |
| B-13 | Interview mode | High (narrative) | M | B-6, B-3 |
| B-14 | Deploy, docs, and demo polish | High (for reviewers) | M | most of A |

### B-1. Multi-language support (M)
Language picker in the header (JavaScript, TypeScript, Python, C++, Java, Go, Rust, and others).
- Server `GET /runtimes` proxies Piston's runtime list (cached for 10 min) and the client builds the picker from it. Only languages installed in Piston are shown.
- The language is stored in `rooms.language` and in the Yjs `meta` map, so switching is live for everyone.
- CodeMirror language extensions are loaded on demand through a `Compartment` (`@codemirror/lang-python`, `lang-cpp`, `lang-java`, `lang-rust`, `@codemirror/legacy-modes` for others).
- Starter templates per language; download uses the right extension.
- Acceptance: switch to Python in one tab, the other tab re-highlights, and Run executes Python.

### B-2. Persisted chat history (S–M)
- `chat_messages(id, room_id, user_id, content, created_at)` with RLS limited to room members.
- On join, load the last 100 messages (paginate upward on scroll). Send by inserting; receive via Postgres Changes, or keep broadcast for speed and insert in parallel.
- The server or RLS stamps `user_id` (no spoofing). The client resolves names from a `profiles` table.
- Extras: unread badge when the chat is collapsed, "X is typing…" over broadcast, Markdown with code blocks, clickable `L42` references that jump the editor to that line.
- The `RealtimeChat` component already accepts `messages` and `onMessage` props for this.

### B-3. Shared run output, stdin, and run history (M)
- When anyone clicks Run, everyone sees "Adi is running…" and then the same result (broadcast the result, or store it in the Yjs `meta` map / a `runs` table).
- A stdin input box and optional command-line args.
- `runs(id, room_id, user_id, language, code_hash, exit_code, duration_ms, created_at)` gives a run history panel: click an entry to see its output and the code snapshot it ran.
- Prevent double-runs: disable Run for everyone while one is in progress.

### B-4. Version history and time travel (L)
The most visually impressive feature for a CRDT-based editor.
- Store snapshots periodically and on manual save: `room_snapshots(id, room_id, ydoc_state, created_by, label, created_at)`. Optionally keep the Yjs update log for fine-grained replay.
- History sidebar: list of snapshots, side-by-side diff against the current version (`@codemirror/merge`), and "Restore" (applies the old text as a new change, so restoring is itself undoable and collaborative).
- **Playback slider:** scrub through the session and watch the code evolve, with author colors per change (Yjs `PermanentUserData` tracks which user wrote what).
- Named checkpoints ("before refactor").

### B-5. AI pair programmer in the room (L)
- A side panel or `/ai` chat command: "explain this", "find the bug", "write tests", "convert to Python". The request includes the current file, the selection, and the last run's stderr.
- Responses stream into the room chat, visible to everyone, as a shared assistant.
- "Apply suggestion" shows a diff and applies it as a normal Yjs edit (so it is collaborative and undoable).
- "Fix this error" button on failed runs.
- Implementation: a server route `/ai` streams from the Claude API (for example `claude-sonnet-5-5` for cost, `claude-opus-5-5` for hard bugs). The API key stays on the server. Same auth and rate limiting as `/execute`, plus a per-user daily token budget.
- Optional inline ghost-text completions as a CodeMirror extension, debounced and only on idle.

### B-6. Room roles and permissions (M)
- Roles from A-15: owner, editor, viewer. Owners can change roles, remove members, rotate the invite link, and lock the room.
- Viewers get `EditorState.readOnly` and can't run code; with a server-authoritative provider (A-14 option 2) the server also rejects their updates, so it isn't just a UI lock.
- Invite links with a role and an expiry (`room_invites(token, room_id, role, expires_at)`).
- Members panel listing everyone with role, online status and last seen.

### B-7. Multi-file projects with a file tree (L–XL)
- The Yjs doc holds `Y.Map<fileId, { name, path, text: Y.Text }>`. The left rail becomes a file tree with create, rename, delete and drag-to-move, all live.
- Tabs for open files; awareness shows which file each user is in (avatars on tabs and tree entries).
- Run sends all files to Piston (it already accepts a `files` array; the first file is the entry point, or pick one).
- Download the project as a zip (`fflate`); import a zip or a GitHub gist.

### B-8. Follow mode, presence avatars, and line comments (M)
- Avatars for online users in the header; click one to **follow** them (your viewport tracks their cursor and active file).
- Cursor labels with names (y-codemirror already renders them; set `colorLight` so selections tint correctly).
- Line comments: select lines, add a comment thread anchored with Yjs relative positions so it survives edits. Good for code review sessions.

### B-9. Profiles, room names, and a dashboard (M)
- `profiles(user_id, display_name, avatar_url, color)`: editable name and cursor color, Google avatar.
- Rooms get a human name. Home becomes a dashboard: recent rooms with name, language, last edited, members' avatars; search; delete or leave a room.
- Short, readable room IDs (for example `brave-otter-42`) instead of raw UUIDs.

### B-10. Sandbox hardening and observability (M)
Reviewers care about this for anything that runs untrusted code.
- Document and enforce the Piston sandbox limits: network disabled, run timeout, memory, process count, output size (truncate at 64 KB with a notice).
- Run Piston in its own Docker network with no internet egress; never expose port 2000 publicly.
- Per-user and global quotas, a concurrency queue, and a circuit breaker when Piston is down.
- Metrics (runs per language, p95 duration, error rate) with a small `/admin` page or Grafana; structured logs from A-12.
- Abuse tests in CI: fork bomb, infinite loop, huge output, and network access attempt all fail safely.

### B-11. Editor quality-of-life (S–M)
- Prettier formatting (`prettier/standalone`, lazy-loaded) with Shift+Alt+F.
- Light/dark theme toggle and font-size setting, saved per user.
- Command palette (Ctrl/Cmd+K): run, save, rename, switch language, copy invite link.
- Keyboard shortcuts: Ctrl+Enter to run, Ctrl+S to save, with a "?" help overlay.
- Lint diagnostics in the gutter for JS/TS (`@codemirror/lint` with an ESLint browser build).

### B-12. Voice/video huddle (L)
- A "Start huddle" button that adds voice (and optionally video) for people in the room. Use a hosted SFU (LiveKit Cloud free tier or Daily) rather than mesh WebRTC.
- Speaking indicators on presence avatars.

### B-13. Interview mode (M)
A strong product story built from B-3, B-4 and B-6:
- The interviewer creates a room from a problem template, with a hidden test suite.
- The candidate edits; the interviewer can watch, follow, and leave private notes.
- "Run tests" runs the hidden tests in Piston and shows pass/fail per case.
- Afterwards, the session playback (B-4) is a replay of how the candidate solved it.

### B-14. Deploy, docs, and demo polish (M)
- Deploy: client on Vercel or Netlify; server, the Yjs server and Piston on Fly.io or a small VPS with Docker Compose; Supabase hosted.
- `docker-compose.yml` for local dev (server, Piston with runtimes preinstalled, optional signaling or Yjs server) and a one-command `make dev`.
- README with an architecture diagram (client ↔ Supabase / Yjs server / Express ↔ Piston), a GIF of two cursors editing, a feature list, and the security model.
- `.env.example` files for client and server.
- Landing page that explains the product, with a "Try a demo room" button.

---

## Recommended roadmap

1. **Week 1:** all of Part A steps 1 and 2 (green build, correct chat, errors visible, no duplicated or lost content, schema in the repo).
2. **Week 2:** A-12 through A-14 (security and a reliable transport), plus B-2 and B-1.
3. **Week 3:** B-3 and B-4 (shared runs, version history and playback) and B-14 (deploy and README). At this point the project demos very well.
4. **Then:** B-5 (AI), B-6 (roles), B-7 (multi-file), and B-13 as a capstone.

## Open questions

- **Transport:** keep peer-to-peer WebRTC (hardened) or move to a server-authoritative Yjs server? This spec recommends the server (A-14 option 2), because it also fixes persistence and access control at the source.
- **RLS today:** the exact policies on `rooms` and the bodies of `create_room` / `join_room` should be pulled from Supabase (A-15) to confirm the assumptions here.
- **Hosting budget:** TURN and an AI API both cost money; decide on limits before enabling them publicly.
