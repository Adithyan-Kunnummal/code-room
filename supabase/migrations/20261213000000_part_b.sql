-- Part B: profiles, room settings and slugs, roles and invites, persisted chat,
-- run history, version snapshots, private notes.

-- Profiles -----------------------------------------------------------------

create table if not exists public.profiles (
    user_id uuid primary key references auth.users (id) on delete cascade,
    display_name text not null default 'Guest' check (char_length(display_name) between 1 and 40),
    avatar_url text,
    color text check (color is null or color ~ '^#[0-9a-fA-F]{6}$'),
    prefs jsonb not null default '{}'::jsonb,
    updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists "profiles are readable" on public.profiles;
create policy "profiles are readable" on public.profiles
    for select to authenticated using (true);

drop policy if exists "users update own profile" on public.profiles;
create policy "users update own profile" on public.profiles
    for update to authenticated
    using (user_id = (select auth.uid()))
    with check (user_id = (select auth.uid()));

create or replace function public.profile_name_from_meta(meta jsonb)
returns text
language sql
immutable
as $$
    select left(coalesce(nullif(meta ->> 'full_name', ''), nullif(meta ->> 'name', ''), 'Guest'), 40);
$$;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    insert into public.profiles (user_id, display_name, avatar_url)
    values (new.id, public.profile_name_from_meta(new.raw_user_meta_data), new.raw_user_meta_data ->> 'avatar_url')
    on conflict (user_id) do nothing;
    return new;
end;
$$;

-- Keeps the profile in sync when a guest links Google or sets a name, unless the
-- user already chose a display name themselves (prefs.custom_name).
create or replace function public.handle_user_updated()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    update public.profiles p
    set display_name = public.profile_name_from_meta(new.raw_user_meta_data),
        avatar_url = coalesce(new.raw_user_meta_data ->> 'avatar_url', p.avatar_url),
        updated_at = now()
    where p.user_id = new.id
      and coalesce((p.prefs ->> 'custom_name')::boolean, false) = false;
    return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
    after insert on auth.users
    for each row execute function public.handle_new_user();

drop trigger if exists on_auth_user_updated on auth.users;
create trigger on_auth_user_updated
    after update of raw_user_meta_data on auth.users
    for each row execute function public.handle_user_updated();

insert into public.profiles (user_id, display_name, avatar_url)
select u.id, public.profile_name_from_meta(u.raw_user_meta_data), u.raw_user_meta_data ->> 'avatar_url'
from auth.users u
on conflict (user_id) do nothing;

-- Rooms: slug, lock, template ---------------------------------------------

alter table public.rooms
    add column if not exists slug text,
    add column if not exists locked boolean not null default false,
    add column if not exists template_id text;

create or replace function public.generate_room_slug()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
    adjectives text[] := array['brave','calm','clever','cosmic','fuzzy','gentle','jolly','keen','lucky','mellow',
                               'nimble','proud','quiet','silly','steady','sunny','swift','witty','bold','bright'];
    animals text[] := array['otter','panda','falcon','fox','koala','badger','heron','lynx','moose','gecko',
                            'walrus','raven','tiger','yak','narwhal','puffin','beaver','llama','owl','seal'];
    candidate text;
begin
    loop
        candidate := adjectives[1 + floor(random() * array_length(adjectives, 1))::int] || '-' ||
                     animals[1 + floor(random() * array_length(animals, 1))::int] || '-' ||
                     (10 + floor(random() * 9990))::int::text;
        exit when not exists (select 1 from public.rooms r where r.slug = candidate);
    end loop;
    return candidate;
end;
$$;

update public.rooms set slug = public.generate_room_slug() where slug is null;
alter table public.rooms alter column slug set default public.generate_room_slug();
alter table public.rooms alter column slug set not null;
create unique index if not exists rooms_slug_key on public.rooms (slug);

-- Members: last seen, profile link, co-member visibility ---------------------

alter table public.room_members
    add column if not exists last_seen_at timestamptz not null default now();

do $$
begin
    if not exists (select 1 from pg_constraint where conname = 'room_members_user_profile_fkey') then
        alter table public.room_members
            add constraint room_members_user_profile_fkey
            foreign key (user_id) references public.profiles (user_id) on delete cascade;
    end if;
end $$;

drop policy if exists "users can read own memberships" on public.room_members;
drop policy if exists "members can read room memberships" on public.room_members;
create policy "members can read room memberships" on public.room_members
    for select to authenticated
    using (public.is_room_member(room_id));

-- Owners and editors may rename; only owners may lock (enforced in set_room_settings).
drop policy if exists "editors can update rooms" on public.rooms;

-- Invites ------------------------------------------------------------------

create table if not exists public.room_invites (
    token text primary key default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
    room_id uuid not null references public.rooms (room_id) on delete cascade,
    role text not null check (role in ('editor', 'viewer')),
    created_by uuid references auth.users (id) on delete set null,
    expires_at timestamptz,
    revoked boolean not null default false,
    created_at timestamptz not null default now()
);

alter table public.room_invites enable row level security;

drop policy if exists "owners read invites" on public.room_invites;
create policy "owners read invites" on public.room_invites
    for select to authenticated
    using (public.is_room_member(room_id, array['owner']));

-- Chat ---------------------------------------------------------------------

create table if not exists public.chat_messages (
    id uuid primary key default gen_random_uuid(),
    room_id uuid not null references public.rooms (room_id) on delete cascade,
    user_id uuid not null default auth.uid() references public.profiles (user_id) on delete cascade,
    kind text not null default 'user' check (kind in ('user', 'assistant')),
    content text not null check (char_length(content) between 1 and 20000),
    created_at timestamptz not null default now()
);

create index if not exists chat_messages_room_created_idx on public.chat_messages (room_id, created_at desc);

alter table public.chat_messages enable row level security;

drop policy if exists "members read chat" on public.chat_messages;
create policy "members read chat" on public.chat_messages
    for select to authenticated
    using (public.is_room_member(room_id));

-- user_id is stamped from the JWT (default + check), so it can't be spoofed.
-- Assistant messages are written by the server with the service role.
drop policy if exists "members post chat" on public.chat_messages;
create policy "members post chat" on public.chat_messages
    for insert to authenticated
    with check (
        user_id = (select auth.uid())
        and kind = 'user'
        and char_length(content) <= 4000
        and public.is_room_member(room_id)
    );

-- Runs ---------------------------------------------------------------------

create table if not exists public.runs (
    id uuid primary key default gen_random_uuid(),
    room_id uuid not null references public.rooms (room_id) on delete cascade,
    user_id uuid references public.profiles (user_id) on delete set null,
    kind text not null default 'run' check (kind in ('run', 'tests')),
    language text not null,
    version text not null,
    files jsonb not null,
    stdin text not null default '',
    stdout text not null default '',
    stderr text not null default '',
    exit_code int,
    signal text,
    duration_ms int not null default 0,
    summary jsonb,
    created_at timestamptz not null default now()
);

create index if not exists runs_room_created_idx on public.runs (room_id, created_at desc);

alter table public.runs enable row level security;

drop policy if exists "members read runs" on public.runs;
create policy "members read runs" on public.runs
    for select to authenticated
    using (public.is_room_member(room_id));

-- Snapshots ----------------------------------------------------------------

create table if not exists public.room_snapshots (
    id uuid primary key default gen_random_uuid(),
    room_id uuid not null references public.rooms (room_id) on delete cascade,
    ydoc_state bytea not null,
    files jsonb not null,
    label text check (label is null or char_length(label) <= 80),
    created_by uuid references public.profiles (user_id) on delete set null,
    created_at timestamptz not null default now()
);

create index if not exists room_snapshots_room_created_idx on public.room_snapshots (room_id, created_at desc);

alter table public.room_snapshots enable row level security;

drop policy if exists "members read snapshots" on public.room_snapshots;
create policy "members read snapshots" on public.room_snapshots
    for select to authenticated
    using (public.is_room_member(room_id));

-- Private notes (interviewer notes, or anyone's scratchpad) -----------------

create table if not exists public.room_notes (
    room_id uuid not null references public.rooms (room_id) on delete cascade,
    user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
    content text not null default '' check (char_length(content) <= 20000),
    updated_at timestamptz not null default now(),
    primary key (room_id, user_id)
);

alter table public.room_notes enable row level security;

drop policy if exists "users manage own notes" on public.room_notes;
create policy "users manage own notes" on public.room_notes
    for all to authenticated
    using (user_id = (select auth.uid()) and public.is_room_member(room_id))
    with check (user_id = (select auth.uid()) and public.is_room_member(room_id));

-- RPCs ---------------------------------------------------------------------

drop function if exists public.create_room();
create or replace function public.create_room(
    p_name text default null,
    p_language text default 'javascript',
    p_template text default null
)
returns table (room_id uuid, slug text)
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_user uuid := auth.uid();
    v_room uuid;
    v_slug text;
begin
    if v_user is null then
        raise exception 'not authenticated' using errcode = '28000';
    end if;
    if p_language !~ '^[a-z0-9+#.-]{1,20}$' then
        raise exception 'invalid language' using errcode = '22023';
    end if;

    insert into public.rooms (owner_id, name, language, template_id)
    values (v_user, nullif(left(trim(coalesce(p_name, '')), 80), ''), p_language, p_template)
    returning rooms.room_id, rooms.slug into v_room, v_slug;
    insert into public.room_members (room_id, user_id, role) values (v_room, v_user, 'owner');
    return query select v_room, v_slug;
end;
$$;

-- Accepts a room uuid or slug. Returns the room id, or null if the room does not
-- exist or is locked to new members.
drop function if exists public.join_room(text);
create or replace function public.join_room(input_room_id text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_user uuid := auth.uid();
    v_room uuid;
    v_locked boolean;
begin
    if v_user is null then
        raise exception 'not authenticated' using errcode = '28000';
    end if;

    if input_room_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        select r.room_id, r.locked into v_room, v_locked from public.rooms r where r.room_id = input_room_id::uuid;
    else
        select r.room_id, r.locked into v_room, v_locked from public.rooms r where r.slug = lower(input_room_id);
    end if;

    if v_room is null then
        return null;
    end if;

    if exists (select 1 from public.room_members m where m.room_id = v_room and m.user_id = v_user) then
        update public.room_members set last_seen_at = now() where room_id = v_room and user_id = v_user;
        return v_room;
    end if;

    if v_locked then
        return null;
    end if;

    insert into public.room_members (room_id, user_id, role) values (v_room, v_user, 'editor');
    return v_room;
end;
$$;

create or replace function public.set_room_settings(p_room uuid, p_name text default null, p_locked boolean default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
    if p_locked is not null and not public.is_room_member(p_room, array['owner']) then
        raise exception 'only owners can lock a room' using errcode = '42501';
    end if;
    if p_name is not null and not public.is_room_member(p_room, array['owner', 'editor']) then
        raise exception 'only owners and editors can rename a room' using errcode = '42501';
    end if;
    update public.rooms
    set name = case when p_name is null then name else nullif(left(trim(p_name), 80), '') end,
        locked = coalesce(p_locked, locked),
        updated_at = now()
    where room_id = p_room;
end;
$$;

create or replace function public.set_member_role(p_room uuid, p_user uuid, p_role text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
    if not public.is_room_member(p_room, array['owner']) then
        raise exception 'only owners can change roles' using errcode = '42501';
    end if;
    if p_role not in ('owner', 'editor', 'viewer') then
        raise exception 'invalid role' using errcode = '22023';
    end if;
    if p_user = auth.uid() and p_role <> 'owner'
       and (select count(*) from public.room_members m where m.room_id = p_room and m.role = 'owner') = 1 then
        raise exception 'a room needs at least one owner' using errcode = '22023';
    end if;
    update public.room_members set role = p_role where room_id = p_room and user_id = p_user;
end;
$$;

-- Owners remove anyone; any member can remove themselves (leave).
create or replace function public.remove_member(p_room uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
    if p_user <> auth.uid() and not public.is_room_member(p_room, array['owner']) then
        raise exception 'only owners can remove members' using errcode = '42501';
    end if;
    if exists (select 1 from public.room_members m where m.room_id = p_room and m.user_id = p_user and m.role = 'owner')
       and (select count(*) from public.room_members m where m.room_id = p_room and m.role = 'owner') = 1 then
        raise exception 'a room needs at least one owner; delete the room instead' using errcode = '22023';
    end if;
    delete from public.room_members where room_id = p_room and user_id = p_user;
end;
$$;

create or replace function public.delete_room(p_room uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
    if not public.is_room_member(p_room, array['owner']) then
        raise exception 'only owners can delete a room' using errcode = '42501';
    end if;
    delete from public.rooms where room_id = p_room;
end;
$$;

create or replace function public.create_invite(p_room uuid, p_role text, p_expires_hours int default 168)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_token text;
begin
    if not public.is_room_member(p_room, array['owner']) then
        raise exception 'only owners can create invites' using errcode = '42501';
    end if;
    if p_role not in ('editor', 'viewer') then
        raise exception 'invalid role' using errcode = '22023';
    end if;
    insert into public.room_invites (room_id, role, created_by, expires_at)
    values (p_room, p_role, auth.uid(),
            case when p_expires_hours is null or p_expires_hours <= 0 then null
                 else now() + make_interval(hours => least(p_expires_hours, 24 * 90)) end)
    returning token into v_token;
    return v_token;
end;
$$;

-- "Rotate invite link": revoke every active invite of the room.
create or replace function public.revoke_invites(p_room uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
    if not public.is_room_member(p_room, array['owner']) then
        raise exception 'only owners can revoke invites' using errcode = '42501';
    end if;
    update public.room_invites set revoked = true where room_id = p_room and not revoked;
end;
$$;

-- Joins with the invite's role, even when the room is locked. Existing members keep their role.
create or replace function public.accept_invite(p_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_user uuid := auth.uid();
    v_invite public.room_invites;
begin
    if v_user is null then
        raise exception 'not authenticated' using errcode = '28000';
    end if;
    select * into v_invite from public.room_invites i
    where i.token = p_token and not i.revoked and (i.expires_at is null or i.expires_at > now());
    if v_invite.token is null then
        return null;
    end if;
    insert into public.room_members (room_id, user_id, role)
    values (v_invite.room_id, v_user, v_invite.role)
    on conflict (room_id, user_id) do update set last_seen_at = now();
    return v_invite.room_id;
end;
$$;

do $$
declare
    f text;
begin
    foreach f in array array[
        'public.create_room(text, text, text)',
        'public.join_room(text)',
        'public.set_room_settings(uuid, text, boolean)',
        'public.set_member_role(uuid, uuid, text)',
        'public.remove_member(uuid, uuid)',
        'public.delete_room(uuid)',
        'public.create_invite(uuid, text, int)',
        'public.revoke_invites(uuid)',
        'public.accept_invite(text)'
    ] loop
        execute format('revoke all on function %s from public, anon', f);
        execute format('grant execute on function %s to authenticated', f);
    end loop;
end $$;

revoke all on function public.generate_room_slug() from public, anon, authenticated;
revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.handle_user_updated() from public, anon, authenticated;
