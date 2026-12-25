-- Demo room for local development ("Try a demo room" on the home page).
insert into public.rooms (room_id, slug, name, file_name, file_content)
values (
    '00000000-0000-4000-8000-000000000001',
    'demo-room',
    'Demo room',
    'hello',
    'console.log("Hello from CodeRoom")' || chr(10)
)
on conflict (room_id) do nothing;
