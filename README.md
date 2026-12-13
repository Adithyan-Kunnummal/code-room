# CodeRoom

Real-time collaborative code editor. Create a room, share the link, and edit a multi-file project together with live cursors. Run it in a sandbox where everyone sees the same output. Chat, review with line comments, scrub through the session's history, ask an AI pair programmer, or run a coding interview with hidden tests.

## Features

- **Live editing**: Yjs CRDT documents synced through a Hocuspocus server, with cursors and selections labelled by name and color.
- **Multi-file projects**: file tree, tabs, an entry file, and avatars showing who is in which file. Download as a zip, or import from a zip or a GitHub gist.
- **Nine languages**: JavaScript, TypeScript, Python, C, C++, Java, Go, Rust and Ruby. The picker lists only runtimes installed in Piston. Highlighting is loaded on demand. Switching language is live for everyone.
- **Shared runs**: everyone sees "Ada is running…" and then the same result. Run accepts stdin and arguments, and the run history keeps each run's output and code.
- **Version history**: automatic and named checkpoints, a side-by-side diff against the current code, collaborative and undoable restore, and a playback slider.
- **AI pair programmer** (optional): explain, find the bug, write tests, fix the error, or `/ai <question>`. Answers stream into the room chat for everyone. "Apply suggestion" shows a diff first. It uses Claude (`claude-opus-5-5`) with server-side fallbacks for refusals.
- **Roles**: owner, editor and viewer. Viewers are read-only, and the server rejects their edits. There are invite links with a role and an expiry, room locking, and a members panel with online status and last seen.
- **Presence**: header avatars, follow mode (your view tracks a teammate's file and line), and line comments anchored with Yjs relative positions.
- **Chat**: persisted history, typing indicator, unread badge, Markdown with code blocks, and `L42` links that jump to a line.
- **Interview mode**: problem templates with hidden tests, a "Run tests" pass/fail report, private interviewer notes, and session playback.
- **Quality of life**: Prettier (Shift+Alt+F), light/dark editor theme and font size, a command palette (Ctrl+K), Ctrl+Enter to run, a `?` help overlay, and syntax-error lint.
- **Voice huddles** (optional): LiveKit audio rooms with speaking indicators on avatars.
- **Dashboard**: named rooms with readable URLs (`/room/brave-otter-42`), search, and delete or leave.

## Architecture

```mermaid
flowchart LR
  B[Browser<br/>React · CodeMirror · Yjs] -- auth, rooms, chat, history (RLS) --> S[(Supabase<br/>Postgres · Auth · Realtime)]
  B -- ws /collab (Yjs sync) --> X[Server<br/>Express + Hocuspocus]
  B -- /execute /tests /ai /huddle/token --> X
  X -- service role --> S
  X -- internal network only --> P[Piston sandbox]
  X -- streaming --> C[Claude API]
  B -- WebRTC audio --> L[LiveKit SFU]
```

- Every client loads the document from the sync server, so content is never duplicated when several people join at once.
- The server saves 2 s after the last edit (at most every 10 s), when the last person leaves, on Ctrl+S, and on shutdown. It also stores a version every 5 minutes and at each named checkpoint.
- The Yjs document holds `files` (id → name + text), `meta` (language, entry file, template), `run` (shared run state, written by the server) and `comments`.

## Local development

Prerequisites: Node 24, Docker, the [Supabase CLI](https://supabase.com/docs/guides/cli), and `make`.

```sh
cp server/.env.example server/.env   # fill in SUPABASE_SECRET_KEY (from `supabase status`)
cp client/.env.example client/.env   # fill in VITE_SUPABASE_PUBLISHABLE_KEY
make runtimes                        # once: installs the language runtimes into Piston
make dev                             # Supabase, server + Piston (Docker), client on :5173
```

`make down` stops everything. To run the server outside Docker, use `cd server && npm run dev` with `PISTON_URL` pointing at a Piston you can reach.

The seed creates a demo room at `/room/demo-room`, which the home page's "Try a demo room" button opens.

### Optional features

- **AI assistant**: set `AI_ENABLED=true`. For credentials, run `ant auth login` on the server machine, or set `ANTHROPIC_API_KEY`. Each user gets a daily token budget (`AI_DAILY_TOKENS`).
- **Huddles**: set `LIVEKIT_URL`, `LIVEKIT_API_KEY` and `LIVEKIT_API_SECRET` (LiveKit Cloud's free tier works).
- **Metrics**: set `ADMIN_TOKEN` (16+ characters) and open `/admin`.

The client asks the server's `GET /config` which features are enabled, and hides the rest.

## Deploy

- **Client**: Vercel (`client/vercel.json`) or Netlify. Set the `VITE_*` variables to the production URLs.
- **Server**: Fly.io (`server/fly.toml`, `server/Dockerfile`) or any Docker host. Keep one machine running, because it holds the live documents.
- **Piston**: a separate private service with no public IP and no internet egress (see `docker-compose.yml`).
- **Supabase**: hosted. Enable Anonymous sign-ins, Manual linking and the Google provider. Run `supabase db pull` and reconcile with `supabase/migrations` before `supabase db push`.

## Scripts

| | client | server |
|---|---|---|
| dev | `npm run dev` | `npm run dev` |
| lint | `npm run lint` | – |
| typecheck | `npm run typecheck` | `npm run typecheck` |
| unit tests | `npm test` | `npm test` (set `PISTON_URL` to include the sandbox abuse tests) |
| e2e (full stack running) | `npm run test:e2e` | – |

CI (`.github/workflows/ci.yml`) runs lint, typecheck, tests and build on every PR. On `main` it also runs the sandbox abuse tests and the Playwright suite against `supabase start` + Piston.

## Security model

- **Database**: RLS limits every table to room members. Rooms, roles, invites and deletion go through `security definer` RPCs that check the caller's role. Chat inserts are stamped with `auth.uid()`, so nobody can post as someone else. Assistant messages can only be written by the server. Private notes are readable only by their author.
- **Sync server**: verifies the access token and room membership on every connection, and only accepts sockets from `CORS_ORIGINS`. Viewers connect read-only. When an owner changes roles, every connection to the room re-authenticates.
- **Runs**: `/execute`, `/tests` and `/ai` need a valid token and an owner or editor role. Runs are rate-limited per user (10 per minute, 200 per day), with at most 4 at once and one run per room at a time. A circuit breaker stops calls when Piston fails repeatedly. The server sets the sandbox limits and ignores any the client sends:

  | Limit | Value |
  |---|---|
  | Run time | 3 s |
  | Compile time | 10 s |
  | Memory | 128 MB (256 MB to compile) |
  | Processes | 64 |
  | Output | 64 KB, then truncated with a notice |
  | Network | none |

  The abuse tests cover a fork bomb, an infinite loop, huge output, memory exhaustion and a network call.
- **Secrets**: the Supabase secret key, the Anthropic credentials and the LiveKit secret stay on the server. The client only ever gets short-lived LiveKit tokens.
