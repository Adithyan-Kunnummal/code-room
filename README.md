# CodeRoom

Real-time collaborative JavaScript editor: create a room, share the link, edit one file together with live cursors, run it in a sandbox, and chat.

## Architecture

```
Browser (React + CodeMirror + Yjs)
  ├── Supabase ── auth (guest + Google), rooms / room_members (RLS), chat broadcast
  └── server (Express, port 3000)
        ├── ws /collab   Hocuspocus Yjs sync: checks the Supabase JWT and room
        │                membership, persists Yjs state to rooms.ydoc_state
        └── POST /execute  validated, authenticated, rate-limited proxy ── Piston (port 2000)
```

- Every client loads the document from the sync server, so content is never duplicated or lost when several people join at once.
- The server saves 2 s after the last edit (at most every 10 s), when the last person leaves, on Ctrl+S, and on shutdown.
- Viewers (`room_members.role = 'viewer'`) connect read-only; the server drops their edits.

## Local development

Prerequisites: Node 24, Docker, the [Supabase CLI](https://supabase.com/docs/guides/cli).

1. **Database**

   ```sh
   supabase start          # applies supabase/migrations and supabase/seed.sql
   supabase status -o env  # shows API_URL and the publishable/secret keys
   ```

   `supabase db reset` rebuilds the database from scratch.

2. **Piston** (code runner; never expose port 2000 publicly)

   ```sh
   docker run -d --privileged --name piston -p 2000:2000 ghcr.io/engineer-man/piston
   curl -X POST localhost:2000/api/v2/packages -H 'content-type: application/json' \
     -d '{"language":"node","version":"20.11.1"}'
   ```

3. **Server**

   ```sh
   cd server
   cp .env.example .env    # fill in SUPABASE_SECRET_KEY
   npm install
   npm run dev
   ```

4. **Client**

   ```sh
   cd client
   cp .env.example .env    # fill in VITE_SUPABASE_PUBLISHABLE_KEY
   npm install
   npm run dev             # http://localhost:5173
   ```

The seed creates a demo room: `00000000-0000-4000-8000-000000000001`.

### Hosted Supabase

- Enable **Anonymous sign-ins** and **Manual linking** (Authentication → Settings), and the Google provider.
- Run `supabase db pull` first and reconcile it with `supabase/migrations` before `supabase db push`.

## Scripts

| | client | server |
|---|---|---|
| dev | `npm run dev` | `npm run dev` |
| lint | `npm run lint` | – |
| typecheck | `npm run typecheck` | `npm run typecheck` |
| unit tests | `npm test` | `npm test` |
| e2e (full stack running) | `npm run test:e2e` | – |

CI (`.github/workflows/ci.yml`) runs lint, typecheck, tests and build on every PR, and the Playwright suite against `supabase start` + Piston on `main`.

## Security model

- Supabase RLS: users can only read rooms they are members of, and only owners/editors can update them. Rooms are created and joined through `security definer` RPCs.
- The sync server verifies the access token and membership on every connection, and only accepts sockets from `CORS_ORIGINS`.
- `/execute` requires a valid access token, allows 10 runs per minute and 200 per day per user, and caps concurrent runs at 4. The server sets the sandbox limits (3 s run time, 128 MB memory) and ignores any the client sends.
- Chat is a Supabase broadcast channel and is not persisted.
