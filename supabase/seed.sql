-- Demo room for local development. Users join it by id with join_room().
insert into public.rooms (room_id, name, file_name, file_content)
values (
    '00000000-0000-4000-8000-000000000001',
    'Demo room',
    'hello',
    'console.log("Hello from CodeRoom")' || chr(10)
)
on conflict (room_id) do nothing;
