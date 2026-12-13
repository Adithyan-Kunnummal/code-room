-- CodeRoom schema: rooms, memberships, RLS and RPCs.
-- Written to be safe on a fresh database and on the existing hosted project
-- (if not exists / or replace). Run `supabase db pull` against the hosted
-- project first and reconcile any differences before pushing.

-- Rooms --------------------------------------------------------------------

create table if not exists public.rooms (
    room_id uuid primary key default gen_random_uuid()
);

alter table public.rooms
    add column if not exists name text,
    add column if not exists file_name text not null default 'untitled',
    add column if not exists language text not null default 'javascript',
    add column if not exists ydoc_state bytea,
    add column if not exists file_content text not null default '',
    add column if not exists owner_id uuid references auth.users (id) on delete set null,
    add column if not exists created_at timestamptz not null default now(),
    add column if not exists updated_at timestamptz not null default now();

-- Members ------------------------------------------------------------------

create table if not exists public.room_members (
    room_id uuid not null references public.rooms (room_id) on delete cascade,
    user_id uuid not null references auth.users (id) on delete cascade,
    role text not null default 'editor' check (role in ('owner', 'editor', 'viewer')),
    joined_at timestamptz not null default now(),
    primary key (room_id, user_id)
);

create index if not exists room_members_user_id_idx on public.room_members (user_id);

-- Helpers ------------------------------------------------------------------

-- security definer so RLS policies can call it without recursing into room_members' own policies.
create or replace function public.is_room_member(p_room_id uuid, p_roles text[] default null)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (
        select 1
        from public.room_members m
        where m.room_id = p_room_id
          and m.user_id = (select auth.uid())
          and (p_roles is null or m.role = any (p_roles))
    );
$$;

-- RLS ----------------------------------------------------------------------

alter table public.rooms enable row level security;
alter table public.room_members enable row level security;

drop policy if exists "members can read rooms" on public.rooms;
create policy "members can read rooms" on public.rooms
    for select to authenticated
    using (public.is_room_member(room_id));

drop policy if exists "editors can update rooms" on public.rooms;
create policy "editors can update rooms" on public.rooms
    for update to authenticated
    using (public.is_room_member(room_id, array['owner', 'editor']))
    with check (public.is_room_member(room_id, array['owner', 'editor']));

drop policy if exists "users can read own memberships" on public.room_members;
create policy "users can read own memberships" on public.room_members
    for select to authenticated
    using (user_id = (select auth.uid()));

-- Inserts go through the RPCs below; no direct insert/delete policies.

-- RPCs ---------------------------------------------------------------------

create or replace function public.create_room()
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_user uuid := auth.uid();
    v_room uuid;
begin
    if v_user is null then
        raise exception 'not authenticated' using errcode = '28000';
    end if;

    insert into public.rooms (owner_id) values (v_user) returning room_id into v_room;
    insert into public.room_members (room_id, user_id, role) values (v_room, v_user, 'owner');
    return v_room;
end;
$$;

-- Returns true and records an editor membership if the room exists.
-- Takes text so a malformed id returns false instead of raising.
create or replace function public.join_room(input_room_id text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_user uuid := auth.uid();
    v_room uuid;
begin
    if v_user is null then
        raise exception 'not authenticated' using errcode = '28000';
    end if;

    if input_room_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        return false;
    end if;
    v_room := input_room_id::uuid;

    if not exists (select 1 from public.rooms r where r.room_id = v_room) then
        return false;
    end if;

    insert into public.room_members (room_id, user_id, role)
    values (v_room, v_user, 'editor')
    on conflict (room_id, user_id) do nothing;
    return true;
end;
$$;

revoke all on function public.create_room() from public, anon;
revoke all on function public.join_room(text) from public, anon;
revoke all on function public.is_room_member(uuid, text[]) from public, anon;
grant execute on function public.create_room() to authenticated;
grant execute on function public.join_room(text) to authenticated;
grant execute on function public.is_room_member(uuid, text[]) to authenticated;
