-- Removes accounts created by the live test (usernames starting with "ci-").
delete from public.profiles where username like 'ci-%';
delete from auth.users where email like 'ci-%@users.primora.app';
