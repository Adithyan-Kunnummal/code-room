# CodeRoom — Project Context

CodeRoom is a real-time collaborative code editor. Users create a room (optionally from an interview template), share a readable link, and edit a multi-file project together. They run it in a Piston sandbox with a shared result, chat (optionally with an AI assistant), comment on lines, and browse version history. SPEC.md Part A is implemented, and Part B is implemented except for the items under "Not done".

## Stack

- **client/**: React 19 + TypeScript, Vite 8, Tailwind CSS v4 (theme tokens in `src/style.css`), React Router 7, CodeMirror 6 (lazy language packs, `@codemirror/merge`, `@codemirror/lint`), Yjs + `y-codemirror.next`, `@hocuspocus/provider`, `react-resizable-panels`, Supabase JS, fflate (zip), Prettier standalone (lazy), livekit-client (lazy). Tests: Vitest (jsdom for components), Playwright e2e in `client/e2e`.
- **server/**: Express 5 + TypeScript. Hosts the Hocuspocus sync server on `ws /collab` and these HTTP routes: `/execute`, `/tests`, `/runtimes`, `/templates`, `/config`, `/ai` (Claude, streaming), `/huddle/token` (LiveKit) and `/admin/metrics`. Uses zod, helmet, express-rate-limit, p-limit and pino. Tests: Vitest + supertest + a real Hocuspocus provider, plus `test/abuse.test.ts` against a real Piston when `PISTON_URL` is set.
- **supabase/**: migrations, seed (demo room `demo-room`) and config.
- **Infra**: `docker-compose.yml` (server + Piston on an internal network), `Makefile` (`make dev`, `make runtimes`), `server/Dockerfile`, `server/fly.toml`, `client/vercel.json`, and CI in `.github/workflows/ci.yml`.

## Environment variables

Client: `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_API_URL`, `VITE_COLLAB_URL`.

Server (validated by `src/env.ts`):
- Required: `SUPABASE_URL`, `SUPABASE_SECRET_KEY`.
- Core: `PORT`, `PISTON_URL`, `CORS_ORIGINS`, `LOG_LEVEL`.
- AI: `AI_ENABLED` and `AI_DAILY_TOKENS`, with `ANTHROPIC_API_KEY` or an `ant auth login` profile.
- Huddles: `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`.
- Metrics: `ADMIN_TOKEN`.

## Database (`supabase/migrations`)

Tables:
- `rooms`: adds `slug`, `locked` and `template_id`.
- `room_members`: role `owner|editor|viewer`, `last_seen_at`.
- `profiles`: display name, avatar, color and `prefs` (theme, font size, `custom_name`). Kept in sync from auth metadata by triggers.
- `room_invites`, `chat_messages` (in the realtime publication), `runs`, `room_snapshots`, and `room_notes` (private to the author).

Every table has RLS limiting it to room members.

RPCs:
- `create_room(name, language, template)` returns `{room_id, slug}`.
- `join_room(uuid or slug)` returns a uuid, or null when the room is unknown or locked.
- `set_room_settings`, `set_member_role`, `remove_member`, `delete_room`, `create_invite`, `revoke_invites` and `accept_invite`.

## Yjs document (`server/src/roomDoc.ts` ↔ `client/src/lib/roomDoc.ts`)

- `files`: `Y.Map<fileId, Y.Map{name, text: Y.Text}>`.
- `meta`: `language`, `entry` (the file Piston runs first) and `template`.
- `run`: shared run state (`status`, `kind`, `by`, `result` JSON, `error`), written only by the server.
- `comments`: `Y.Array` of line comments with Yjs relative-position anchors.
- Rooms saved with the legacy `Y.Text('codemirror')` are migrated into `files` on load.

## Client structure

- `hooks/useRoomDoc`: provider lifecycle, status, files, meta, run state, comments, peers (awareness `user` and `where` = file + line), save, checkpoint and members-changed messages.
- `hooks/useCodeView`: one `EditorView` per active file, with compartments for language, theme, font size and read-only, plus comment gutter, syntax lint and keymaps.
- `components/editor/Editor`: orchestrates the file tree, tabs, header, side panels, command palette, help overlay, settings and AI diff modal.
  - Top tabs: Output, Runs, Problem.
  - Bottom tabs: Chat, Comments, History, Members, Notes.
- Routes:
  - `/`: dashboard and landing page.
  - `/room/:slugOrId`
  - `/invite/:token`
  - `/admin`: metrics.

## Not done / follow-ups

- Playback steps between stored snapshots. It does not have per-character author colors (Yjs `PermanentUserData`).
- Lint shows syntax errors only, not ESLint rules.
- AI inline ghost-text completions (marked optional in the spec) are not built.
- No GIF in the README.
- The e2e suite, the abuse tests and `make dev`/`make runtimes` have not been run locally (no Docker). CI runs them on `main`.
- The Piston package versions in the `Makefile` `RUNTIMES` list are unverified.
- Hosted DB: reconcile with `supabase db pull` before pushing. Regenerate `client/src/lib/database.types.ts` from the real schema.
- The AI daily budget is in memory, so it resets on restart.
- Merging memberships when Google sign-in falls back to another existing account (A-9).
