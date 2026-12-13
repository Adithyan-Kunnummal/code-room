-- B-2: clients receive chat messages (including the server's assistant replies)
-- through Postgres Changes. RLS on chat_messages limits delivery to room members.
do $$
begin
    if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
       and not exists (
           select 1 from pg_publication_tables
           where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'chat_messages'
       ) then
        alter publication supabase_realtime add table public.chat_messages;
    end if;
end;
$$;
