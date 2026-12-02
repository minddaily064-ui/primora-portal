-- Run by the deploy workflow with psql variables :u :n :pw :groq :gem. Creates the first admin once and stores AI keys.
select set_config('primora.u', :'u', false), set_config('primora.n', :'n', false), set_config('primora.pw', :'pw', false),
       set_config('primora.groq', :'groq', false), set_config('primora.gem', :'gem', false) \g /dev/null
do $$
declare uid uuid := gen_random_uuid(); u text := lower(current_setting('primora.u')); pw text := current_setting('primora.pw');
begin
  if not exists (select 1 from public.profiles where username = u) and length(pw) >= 6 then
    perform public._auth_create(uid, u || '@users.primora.app', pw, u);
    insert into public.profiles(id, username, full_name, role, must_change_password)
    values (uid, u, current_setting('primora.n'), 'admin', false);
    raise notice 'Created admin %', u;
  end if;
  if current_setting('primora.groq') <> '' then
    insert into public.app_secrets(key, value) values ('groq_api_key', current_setting('primora.groq'))
    on conflict (key) do update set value = excluded.value, updated_at = now();
  end if;
  if current_setting('primora.gem') <> '' then
    insert into public.app_secrets(key, value) values ('gemini_api_key', current_setting('primora.gem'))
    on conflict (key) do update set value = excluded.value, updated_at = now();
  end if;
  update public.settings set value = 'false' where key = 'ai_mock';
end $$;
select set_config('primora.pw', '', false), set_config('primora.groq', '', false), set_config('primora.gem', '', false) \g /dev/null
