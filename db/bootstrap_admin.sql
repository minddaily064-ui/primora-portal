-- Run ONCE in the Supabase SQL editor after creating your first user in
-- Authentication > Users > "Add user" with email  <your-username>@users.primora.app  and a strong password
-- (tick "Auto Confirm User"). Replace 'mohit' and the name below with your own.
insert into public.profiles (id, username, full_name, role, must_change_password)
select id, 'mohit', 'Mohit', 'admin', false
from auth.users where email = 'mohit@users.primora.app'
on conflict (id) do update set role = 'admin';
