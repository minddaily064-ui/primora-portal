-- =====================================================================
-- Primora Research Portal: database schema (run once in Supabase SQL editor)
-- Security model: every table has Row Level Security ON and NO policies,
-- so the browser can never read or write tables directly. All access goes
-- through the SECURITY DEFINER functions below, which check the caller's role.
-- =====================================================================

create extension if not exists pgcrypto;

-- Safe by default: Postgres gives EXECUTE on every new function to PUBLIC, and Supabase also grants
-- it to anon/authenticated in schema public. Remove both so a function added later (patch files, SQL
-- editor) is callable by nobody until it is granted on purpose. See public._apply_function_grants().
alter default privileges revoke execute on functions from public;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;

-- ---------- tables ----------
create table if not exists public.settings (
  key text primary key,
  value jsonb not null
);

create table if not exists public.tiers (
  id text primary key,                      -- e.g. 'constellation'
  name text not null,
  position int not null default 0,          -- order in the program (Stardust 1, Drift 2, ...)
  tagline text default '',
  description text default '',
  pass_stars int not null default 20,       -- stars needed to complete the tier
  is_active boolean not null default true,
  created_at timestamptz default now()
);

create table if not exists public.modules (
  id text primary key,                      -- e.g. 'constellation.C4'
  tier_id text not null references public.tiers(id) on delete cascade,
  code text not null,                       -- 'C4', 'GATE1'
  position int not null,
  kind text not null check (kind in ('module','gate','info')),
  arc text default '',
  title text not null,
  summary text default '',
  meta jsonb not null default '[]'::jsonb,      -- header rows [{label,value}]
  sections jsonb not null default '[]'::jsonb,  -- [{key,title,html,audience:'all'|'staff'}]
  rubric jsonb not null default '{"criteria":[]}'::jsonb,
  stars_available int not null default 3,
  is_active boolean not null default true,
  updated_at timestamptz default now()
);
create index if not exists modules_tier_pos on public.modules(tier_id, position);

create table if not exists public.pages (
  slug text primary key,
  title text not null,
  html text not null default '',
  audience text not null default 'all' check (audience in ('all','staff')),
  position int not null default 0
);

create table if not exists public.profiles (
  id uuid primary key,                      -- = auth.users.id
  username text unique not null,
  full_name text not null default '',
  role text not null check (role in ('admin','reviewer','student')),
  tier_id text references public.tiers(id) on delete set null,
  must_change_password boolean not null default true,
  is_active boolean not null default true,
  research jsonb not null default '{}'::jsonb,  -- research profile (broad idea, question, track ...)
  created_at timestamptz default now(),
  last_seen_at timestamptz
);

create table if not exists public.reviewer_assignments (
  reviewer_id uuid references public.profiles(id) on delete cascade,
  student_id uuid references public.profiles(id) on delete cascade,
  primary key (reviewer_id, student_id)
);

create table if not exists public.progress (
  student_id uuid references public.profiles(id) on delete cascade,
  module_id text references public.modules(id) on delete cascade,
  status text not null default 'not_started'
    check (status in ('not_started','in_progress','submitted','returned','passed','locked_out')),
  stars int not null default 0,
  attempts int not null default 0,
  sections_read jsonb not null default '[]'::jsonb,
  draft_body text not null default '',
  draft_disclosure jsonb not null default '{}'::jsonb,
  draft_saved_at timestamptz,
  updated_at timestamptz default now(),
  primary key (student_id, module_id)
);

create table if not exists public.submissions (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  module_id text not null references public.modules(id) on delete cascade,
  version int not null,
  body text not null,
  disclosure jsonb not null default '{}'::jsonb,
  file_ids jsonb not null default '[]'::jsonb,
  status text not null default 'submitted' check (status in ('submitted','returned','passed')),
  created_at timestamptz default now()
);
create index if not exists submissions_student on public.submissions(student_id, module_id);

create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references public.submissions(id) on delete cascade,
  reviewer_id uuid references public.profiles(id) on delete set null,
  scores jsonb not null default '[]'::jsonb,   -- [{criterion, level 0..3}]
  stars int not null default 0,
  decision text not null check (decision in ('pass','conditional','not_yet')),
  feedback text not null default '',
  micro_defense jsonb not null default '{}'::jsonb,
  created_at timestamptz default now()
);

create table if not exists public.uploads (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  module_id text references public.modules(id) on delete set null,
  name text not null,
  size int not null default 0,
  mime text default '',
  path text not null unique,
  extracted_text text default '',
  created_at timestamptz default now()
);

create table if not exists public.copilot_messages (
  id bigserial primary key,
  student_id uuid not null references public.profiles(id) on delete cascade,
  module_id text,
  role text not null check (role in ('user','assistant')),
  content text not null,
  provider text default '',
  flags jsonb not null default '[]'::jsonb,
  created_at timestamptz default now()
);
create index if not exists copilot_student_day on public.copilot_messages(student_id, created_at);

create table if not exists public.password_reset_requests (
  id bigserial primary key,
  username text not null,
  status text not null default 'open' check (status in ('open','done','dismissed')),
  created_at timestamptz default now(),
  resolved_by uuid,
  resolved_at timestamptz
);

create table if not exists public.safeguarding_alerts (
  id bigserial primary key,
  student_id uuid references public.profiles(id) on delete cascade,
  excerpt text not null,
  status text not null default 'open' check (status in ('open','resolved')),
  note text default '',
  created_at timestamptz default now()
);

create table if not exists public.audit_log (
  id bigserial primary key,
  actor_id uuid,
  action text not null,
  target text default '',
  details jsonb default '{}'::jsonb,
  created_at timestamptz default now()
);

-- Lock every table: RLS on, no policies, no direct grants.
do $$ declare t text; begin
  foreach t in array array['settings','tiers','modules','pages','profiles','reviewer_assignments','progress',
    'submissions','reviews','uploads','copilot_messages','password_reset_requests','safeguarding_alerts','audit_log']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

insert into public.settings(key, value) values
  ('copilot_daily_limit', '30'::jsonb),
  ('max_attempts', '3'::jsonb),
  ('program_name', '"Primora Research"'::jsonb)
on conflict (key) do nothing;

-- ---------- helpers ----------
create or replace function public._me() returns public.profiles
language sql stable security definer set search_path = public as $$
  select * from public.profiles where id = auth.uid() and is_active $$;

create or replace function public._require(roles text[]) returns public.profiles
language plpgsql stable security definer set search_path = public as $$
declare m public.profiles;
begin
  select * into m from public.profiles where id = auth.uid();
  if m.id is null or not m.is_active then raise exception 'Not signed in or account disabled' using errcode = '42501'; end if;
  if not (m.role = any(roles)) then raise exception 'You do not have permission to do this' using errcode = '42501'; end if;
  -- Forced password change is enforced here, not only in the browser: until the user picks their own
  -- password they can only call get_session and password_changed (which use _require_session).
  if m.must_change_password then raise exception 'Please choose a new password first' using errcode = '42501'; end if;
  return m;
end $$;

-- Like _require for any role, but still allowed while must_change_password is set.
create or replace function public._require_session() returns public.profiles
language plpgsql stable security definer set search_path = public as $$
declare m public.profiles;
begin
  select * into m from public.profiles where id = auth.uid();
  if m.id is null or not m.is_active then raise exception 'Not signed in or account disabled' using errcode = '42501'; end if;
  return m;
end $$;

create or replace function public._setting(k text) returns jsonb
language sql stable security definer set search_path = public as $$ select value from public.settings where key = k $$;

create or replace function public._audit(action text, target text, details jsonb default '{}'::jsonb) returns void
language sql security definer set search_path = public as $$
  insert into public.audit_log(actor_id, action, target, details) values (auth.uid(), action, target, coalesce(details,'{}'::jsonb)) $$;

-- can this staff member see this student?
create or replace function public._can_see_student(staff public.profiles, sid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select staff.role = 'admin'
      or (staff.role = 'reviewer' and exists (select 1 from public.reviewer_assignments a where a.reviewer_id = staff.id and a.student_id = sid))
      or staff.id = sid $$;

-- module list for a student with lock logic
create or replace function public._student_modules(sid uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare st public.profiles; result jsonb := '[]'::jsonb; r record; prev_ok_view boolean := true; all_prev_passed boolean := true;
begin
  select * into st from public.profiles where id = sid;
  for r in
    select m.id, m.code, m.title, m.kind, m.arc, m.position, m.summary, m.stars_available,
           coalesce(p.status,'not_started') status, coalesce(p.stars,0) stars, coalesce(p.attempts,0) attempts,
           coalesce(jsonb_array_length(p.sections_read),0) n_read, jsonb_array_length(m.sections) n_sections
    from public.modules m left join public.progress p on p.module_id = m.id and p.student_id = sid
    where m.tier_id = st.tier_id and m.is_active order by m.position
  loop
    result := result || jsonb_build_object(
      'id', r.id, 'code', r.code, 'title', r.title, 'kind', r.kind, 'arc', r.arc, 'summary', r.summary,
      'stars_available', r.stars_available, 'status', r.status, 'stars', r.stars, 'attempts', r.attempts,
      'last_decision', (select rv.decision from public.reviews rv join public.submissions sb on sb.id = rv.submission_id
                        where sb.student_id = sid and sb.module_id = r.id order by rv.created_at desc limit 1),
      'sections_read', r.n_read, 'sections_total', r.n_sections,
      'can_view', prev_ok_view, 'can_submit', all_prev_passed and r.kind <> 'info');
    prev_ok_view := r.status in ('submitted','returned','passed') or (r.kind = 'info' and prev_ok_view);
    -- submit and continue: the next module opens for submission once the previous one is SUBMITTED (stars come later)
    all_prev_passed := all_prev_passed and (r.status in ('submitted','returned','passed') or r.kind = 'info');
  end loop;
  return result;
end $$;

-- ---------- public (anon) ----------
create or replace function public.ping(p jsonb default '{}'::jsonb) returns jsonb
language sql security definer set search_path = public as $$ select jsonb_build_object('ok', true, 'at', now()) $$;

create or replace function public.request_password_reset(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u text := lower(trim(coalesce(p->>'username','')));
begin
  if u = '' or length(u) > 64 then return jsonb_build_object('ok', true); end if;
  if exists (select 1 from public.profiles where username = u)
     and (select count(*) from public.password_reset_requests where username = u and created_at > now() - interval '1 day') < 3 then
    insert into public.password_reset_requests(username) values (u);
  end if;
  return jsonb_build_object('ok', true);  -- same answer whether or not the user exists
end $$;

-- ---------- any signed-in user ----------
create or replace function public.get_session(p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.profiles := public._require_session(); t public.tiers;
begin
  update public.profiles set last_seen_at = now() where id = m.id;
  select * into t from public.tiers where id = m.tier_id;
  return jsonb_build_object('profile', jsonb_build_object('id', m.id, 'username', m.username, 'full_name', m.full_name,
           'role', m.role, 'tier_id', m.tier_id, 'must_change_password', m.must_change_password, 'research', m.research),
         'tier', case when t.id is null then null else to_jsonb(t) end,
         'program_name', public._setting('program_name'));
end $$;

create or replace function public.password_changed(p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.profiles := public._require_session();
begin
  update public.profiles set must_change_password = false where id = m.id;
  perform public._audit('password_changed', m.username);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.list_pages(p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.profiles := public._require(array['admin','reviewer','student']);
begin
  return coalesce((select jsonb_agg(jsonb_build_object('slug', slug, 'title', title) order by position)
    from public.pages where audience = 'all' or m.role <> 'student'), '[]'::jsonb);
end $$;

create or replace function public.get_page(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.profiles := public._require(array['admin','reviewer','student']); pg public.pages;
begin
  select * into pg from public.pages where slug = p->>'slug';
  if pg.slug is null or (pg.audience = 'staff' and m.role = 'student') then raise exception 'Page not found'; end if;
  return to_jsonb(pg);
end $$;

-- ---------- student ----------
create or replace function public.student_overview(p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.profiles := public._require(array['student']); mods jsonb; t public.tiers; stars int; passed int; total int; nxt jsonb;
begin
  select * into t from public.tiers where id = m.tier_id;
  mods := public._student_modules(m.id);
  select coalesce(sum((x->>'stars')::int),0), count(*) filter (where x->>'status' = 'passed'), count(*) filter (where x->>'kind' <> 'info')
    into stars, passed, total from jsonb_array_elements(mods) x;
  select x into nxt from jsonb_array_elements(mods) x where x->>'status' <> 'passed' and x->>'kind' <> 'info' and (x->>'can_view')::boolean limit 1;
  return jsonb_build_object('tier', to_jsonb(t), 'modules', mods, 'stars', stars,
    'stars_possible', coalesce((select sum(stars_available) from public.modules where tier_id = m.tier_id and is_active and kind='module'),0),
    'passed', passed, 'total', total, 'next', nxt, 'research', m.research,
    'complete', total > 0 and passed = total and stars >= coalesce(t.pass_stars,0),
    'open_returns', (select count(*) from public.progress where student_id = m.id and status = 'returned'));
end $$;

create or replace function public.get_module(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.profiles := public._require(array['admin','reviewer','student']); md public.modules; sid uuid; info jsonb; pr public.progress; secs jsonb;
begin
  select * into md from public.modules where id = p->>'module_id';
  if md.id is null then raise exception 'Module not found'; end if;
  sid := coalesce(nullif(p->>'student_id','')::uuid, m.id);
  if m.role = 'student' then
    sid := m.id;
    if md.tier_id is distinct from m.tier_id or not md.is_active then raise exception 'This module is not in your tier'; end if;
    select x into info from jsonb_array_elements(public._student_modules(m.id)) x where x->>'id' = md.id;
    if not coalesce((info->>'can_view')::boolean, false) then raise exception 'This module unlocks after you submit the previous one'; end if;
    select coalesce(jsonb_agg(s), '[]'::jsonb) into secs from jsonb_array_elements(md.sections) s where coalesce(s->>'audience','all') = 'all';
  else
    if sid <> m.id and not public._can_see_student(m, sid) then raise exception 'Student not assigned to you'; end if;
    secs := md.sections;
    select x into info from jsonb_array_elements(public._student_modules(sid)) x where x->>'id' = md.id;
  end if;
  select * into pr from public.progress where student_id = sid and module_id = md.id;
  return jsonb_build_object(
    'module', jsonb_build_object('id', md.id, 'tier_id', md.tier_id, 'code', md.code, 'title', md.title, 'kind', md.kind,
       'arc', md.arc, 'summary', md.summary, 'meta', md.meta, 'sections', secs, 'rubric', md.rubric, 'stars_available', md.stars_available),
    'state', coalesce(info, '{}'::jsonb),
    'progress', case when pr.student_id is null then null else jsonb_build_object('status', pr.status, 'stars', pr.stars,
       'attempts', pr.attempts, 'sections_read', pr.sections_read, 'draft_body', pr.draft_body,
       'draft_disclosure', pr.draft_disclosure, 'draft_saved_at', pr.draft_saved_at) end,
    'max_attempts', public._setting('max_attempts'),
    'submissions', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'version', s.version, 'body', s.body,
        'disclosure', s.disclosure, 'file_ids', s.file_ids, 'status', s.status, 'created_at', s.created_at,
        'reviews', coalesce((select jsonb_agg(jsonb_build_object('stars', r.stars, 'decision', r.decision, 'feedback', r.feedback,
              'scores', r.scores, 'created_at', r.created_at,
              'reviewer', (select full_name from public.profiles where id = r.reviewer_id)) order by r.created_at)
            from public.reviews r where r.submission_id = s.id), '[]'::jsonb)) order by s.version desc)
      from public.submissions s where s.student_id = sid and s.module_id = md.id), '[]'::jsonb),
    'uploads', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'name', u.name, 'size', u.size, 'mime', u.mime,
        'path', u.path, 'has_text', length(coalesce(u.extracted_text,'')) > 0, 'created_at', u.created_at) order by u.created_at desc)
      from public.uploads u where u.owner_id = sid and u.module_id = md.id), '[]'::jsonb));
end $$;

create or replace function public._touch_progress(sid uuid, mid text) returns public.progress
language plpgsql security definer set search_path = public as $$
declare pr public.progress;
begin
  insert into public.progress(student_id, module_id, status) values (sid, mid, 'in_progress')
  on conflict (student_id, module_id) do nothing;
  update public.progress set status = 'in_progress' where student_id = sid and module_id = mid and status = 'not_started';
  select * into pr from public.progress where student_id = sid and module_id = mid;
  return pr;
end $$;

create or replace function public._student_module_check(m public.profiles, mid text, need_submit boolean) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare info jsonb;
begin
  select x into info from jsonb_array_elements(public._student_modules(m.id)) x where x->>'id' = mid;
  if info is null then raise exception 'This module is not in your tier'; end if;
  if not (info->>'can_view')::boolean then raise exception 'This module is still locked'; end if;
  if need_submit and not (info->>'can_submit')::boolean then
    raise exception 'Submit the earlier modules first, then this one opens'; end if;
  return info;
end $$;

create or replace function public.mark_section_read(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.profiles := public._require(array['student']); k text := p->>'section_key'; pr public.progress;
begin
  perform public._student_module_check(m, p->>'module_id', false);
  pr := public._touch_progress(m.id, p->>'module_id');
  if k is not null and not (pr.sections_read ? k) then
    update public.progress set sections_read = sections_read || to_jsonb(k), updated_at = now()
      where student_id = m.id and module_id = p->>'module_id';
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.save_draft(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.profiles := public._require(array['student']);
begin
  perform public._student_module_check(m, p->>'module_id', false);
  if length(coalesce(p->>'body','')) > 100000 then raise exception 'Draft is too long (100,000 characters max)'; end if;
  perform public._touch_progress(m.id, p->>'module_id');
  update public.progress set draft_body = coalesce(p->>'body',''), draft_disclosure = coalesce(p->'disclosure','{}'::jsonb),
    draft_saved_at = now(), updated_at = now() where student_id = m.id and module_id = p->>'module_id';
  return jsonb_build_object('ok', true, 'saved_at', now());
end $$;

create or replace function public.submit_module(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.profiles := public._require(array['student']); mid text := p->>'module_id'; pr public.progress;
        v int; sid uuid; maxa int := coalesce((public._setting('max_attempts'))::int, 3); files jsonb := coalesce(p->'file_ids','[]'::jsonb);
begin
  perform public._student_module_check(m, mid, true);
  pr := public._touch_progress(m.id, mid);
  if pr.status = 'submitted' then raise exception 'This module is already waiting for review'; end if;
  if pr.status = 'passed' then raise exception 'This module has already passed'; end if;
  if pr.status = 'locked_out' or pr.attempts >= maxa then
    raise exception 'You have used all % attempts for this module. Please talk to your reviewer or an admin.', maxa; end if;
  if length(trim(coalesce(p->>'body',''))) < 50 then raise exception 'Your submission is too short. Write at least a few sentences.'; end if;
  if length(p->>'body') > 100000 then raise exception 'Submission is too long (100,000 characters max)'; end if;
  if coalesce((p->'disclosure'->>'honesty')::boolean, false) is not true then
    raise exception 'Please complete the AI and Human Help Disclosure and tick the honesty statement'; end if;
  if exists (select 1 from jsonb_array_elements_text(files) f where not exists
      (select 1 from public.uploads u where u.id::text = f and u.owner_id = m.id)) then
    raise exception 'One of the attached files was not found'; end if;
  select coalesce(max(version),0) + 1 into v from public.submissions where student_id = m.id and module_id = mid;
  insert into public.submissions(student_id, module_id, version, body, disclosure, file_ids)
    values (m.id, mid, v, p->>'body', p->'disclosure', files) returning id into sid;
  update public.progress set status = 'submitted', attempts = attempts + 1, draft_body = p->>'body',
    draft_disclosure = p->'disclosure', updated_at = now() where student_id = m.id and module_id = mid;
  return jsonb_build_object('ok', true, 'submission_id', sid, 'version', v);
end $$;

create or replace function public.update_research_profile(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.profiles := public._require(array['student']); clean jsonb := '{}'::jsonb; k text;
begin
  foreach k in array array['broad_idea','current_question','track_primary','track_secondary','hours_per_week','keywords','constraints','method','notes'] loop
    if p ? k then clean := clean || jsonb_build_object(k, left(coalesce(p->>k,''), 2000)); end if;
  end loop;
  update public.profiles set research = research || clean where id = m.id;
  return jsonb_build_object('ok', true, 'research', (select research from public.profiles where id = m.id));
end $$;

create or replace function public.register_upload(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.profiles := public._require(array['student']); new_id uuid;
begin
  if p->>'path' is null or split_part(p->>'path','/',1) <> m.id::text or length(p->>'path') > 500
     or p->>'path' ~ '(\.\.|//|\\|[[:cntrl:]])' or p->>'path' ~ '/$' then raise exception 'Invalid file path'; end if;
  if coalesce((p->>'size')::int,0) > 10485760 then raise exception 'Files must be 10 MB or smaller'; end if;
  if coalesce((p->>'size')::int,0) < 0 then raise exception 'Invalid file size'; end if;
  if p->>'module_id' is not null then perform public._student_module_check(m, p->>'module_id', false); end if;
  insert into public.uploads(owner_id, module_id, name, size, mime, path, extracted_text)
  values (m.id, p->>'module_id', left(coalesce(nullif(trim(p->>'name'),''),'file'),200), coalesce((p->>'size')::int,0),
          -- mime is shown to staff and decides whether a file may be previewed: keep only a well-formed type/subtype
          case when lower(p->>'mime') ~ '^[a-z0-9][a-z0-9!#$&^_.+-]{0,60}/[a-z0-9][a-z0-9!#$&^_.+-]{0,60}$' then lower(p->>'mime') else '' end,
          p->>'path', left(coalesce(p->>'extracted_text',''), 60000)) returning id into new_id;
  -- size before compression in the browser (for the admin storage page)
  update public.uploads set original_size = nullif(p->>'original_size','')::int where id = new_id;
  return jsonb_build_object('ok', true, 'id', new_id);
end $$;

create or replace function public.delete_upload(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.profiles := public._require(array['student']); path text;
begin
  if exists (select 1 from public.submissions s where s.student_id = m.id and s.file_ids ? (p->>'id')) then
    raise exception 'This file is part of a submission and cannot be deleted'; end if;
  delete from public.uploads where id = (p->>'id')::uuid and owner_id = m.id returning uploads.path into path;
  return jsonb_build_object('ok', path is not null, 'path', path);
end $$;

create or replace function public.copilot_history(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.profiles := public._require(array['student']);
begin
  return jsonb_build_object(
    'messages', coalesce((select jsonb_agg(jsonb_build_object('role', role, 'content', content, 'created_at', created_at) order by id)
      from (select * from public.copilot_messages where student_id = m.id and module_id is not distinct from (p->>'module_id')
            order by id desc limit 40) q), '[]'::jsonb),
    'used_today', (select count(*) from public.copilot_messages where student_id = m.id and role = 'user' and created_at > date_trunc('day', now())),
    'limit', public._setting('copilot_daily_limit'));
end $$;

-- ---------- reviewer / admin ----------
create or replace function public._student_summary(sid uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', pr.id, 'username', pr.username, 'full_name', pr.full_name, 'tier_id', pr.tier_id,
    'tier_name', t.name, 'is_active', pr.is_active, 'last_seen_at', pr.last_seen_at, 'research', pr.research,
    'stars', coalesce((select sum(stars) from public.progress where student_id = pr.id),0),
    'passed', (select count(*) from public.progress g join public.modules md on md.id = g.module_id
                where g.student_id = pr.id and g.status = 'passed' and md.tier_id = pr.tier_id),
    'total', (select count(*) from public.modules where tier_id = pr.tier_id and is_active and kind <> 'info'),
    'awaiting', (select count(*) from public.progress where student_id = pr.id and status = 'submitted'))
  from public.profiles pr left join public.tiers t on t.id = pr.tier_id where pr.id = sid $$;

create or replace function public.reviewer_overview(p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.profiles := public._require(array['admin','reviewer']); only_mine boolean := m.role = 'reviewer' or coalesce((p->>'mine')::boolean,false);
begin
  return jsonb_build_object(
    'students', coalesce((select jsonb_agg(public._student_summary(s.id) order by s.full_name) from public.profiles s
       where s.role = 'student' and (not only_mine or exists (select 1 from public.reviewer_assignments a where a.reviewer_id = m.id and a.student_id = s.id))), '[]'::jsonb),
    'queue', coalesce((select jsonb_agg(jsonb_build_object('submission_id', sb.id, 'student_id', sb.student_id,
        'student_name', s.full_name, 'username', s.username, 'module_id', sb.module_id, 'module_code', md.code,
        'module_title', md.title, 'kind', md.kind, 'version', sb.version, 'created_at', sb.created_at,
        'waiting_days', extract(day from now() - sb.created_at)::int) order by sb.created_at)
      from public.submissions sb join public.profiles s on s.id = sb.student_id join public.modules md on md.id = sb.module_id
      where sb.status = 'submitted' and (not only_mine or exists (select 1 from public.reviewer_assignments a where a.reviewer_id = m.id and a.student_id = sb.student_id))), '[]'::jsonb),
    'reviewed_recently', coalesce((select jsonb_agg(x order by x->>'created_at' desc) from (
        select jsonb_build_object('submission_id', r.submission_id, 'student_name', s.full_name, 'module_code', md.code,
          'decision', r.decision, 'stars', r.stars, 'created_at', r.created_at) x
        from public.reviews r join public.submissions sb on sb.id = r.submission_id join public.profiles s on s.id = sb.student_id
        join public.modules md on md.id = sb.module_id where r.reviewer_id = m.id order by r.created_at desc limit 15) q), '[]'::jsonb));
end $$;

create or replace function public.reviewer_student(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.profiles := public._require(array['admin','reviewer']); sid uuid := (p->>'student_id')::uuid;
begin
  if not public._can_see_student(m, sid) then raise exception 'Student not assigned to you'; end if;
  return jsonb_build_object('student', public._student_summary(sid), 'modules', public._student_modules(sid),
    'submissions', coalesce((select jsonb_agg(jsonb_build_object('id', sb.id, 'module_id', sb.module_id, 'module_code', md.code,
        'version', sb.version, 'status', sb.status, 'created_at', sb.created_at) order by sb.created_at desc)
      from public.submissions sb join public.modules md on md.id = sb.module_id where sb.student_id = sid), '[]'::jsonb),
    'copilot', jsonb_build_object('messages_total', (select count(*) from public.copilot_messages where student_id = sid and role = 'user'),
       'flagged', (select count(*) from public.copilot_messages where student_id = sid and jsonb_array_length(flags) > 0)));
end $$;

create or replace function public.get_submission(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.profiles := public._require(array['admin','reviewer']); sb public.submissions; md public.modules;
begin
  select * into sb from public.submissions where id = (p->>'submission_id')::uuid;
  if sb.id is null then raise exception 'Submission not found'; end if;
  if not public._can_see_student(m, sb.student_id) then raise exception 'Student not assigned to you'; end if;
  select * into md from public.modules where id = sb.module_id;
  return jsonb_build_object('submission', to_jsonb(sb), 'student', public._student_summary(sb.student_id),
    'module', jsonb_build_object('id', md.id, 'code', md.code, 'title', md.title, 'kind', md.kind, 'rubric', md.rubric,
      'stars_available', md.stars_available,
      'deliverable', (select s->>'html' from jsonb_array_elements(md.sections) s where s->>'key' = 'deliverable' limit 1),
      'reviewer_notes', (select s->>'html' from jsonb_array_elements(md.sections) s where s->>'key' = 'reviewer_notes' limit 1),
      'quality_gate', (select s->>'html' from jsonb_array_elements(md.sections) s where s->>'key' in ('quality_gate','gate_rubric') limit 1)),
    'files', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'name', u.name, 'size', u.size, 'path', u.path, 'mime', u.mime))
       from public.uploads u where sb.file_ids ? u.id::text), '[]'::jsonb),
    'versions', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'version', o.version, 'status', o.status, 'created_at', o.created_at,
        'body', o.body,
        'reviews', coalesce((select jsonb_agg(jsonb_build_object('stars', r.stars, 'decision', r.decision, 'feedback', r.feedback, 'created_at', r.created_at,
              'reviewer', (select full_name from public.profiles where id = r.reviewer_id))) from public.reviews r where r.submission_id = o.id), '[]'::jsonb))
        order by o.version desc)
      from public.submissions o where o.student_id = sb.student_id and o.module_id = sb.module_id), '[]'::jsonb),
    'process', jsonb_build_object(
      'copilot_messages_this_module', (select count(*) from public.copilot_messages c where c.student_id = sb.student_id and c.module_id = sb.module_id and c.role = 'user'),
      'copilot_flags', (select count(*) from public.copilot_messages c where c.student_id = sb.student_id and jsonb_array_length(c.flags) > 0),
      'sections_read', (select sections_read from public.progress where student_id = sb.student_id and module_id = sb.module_id),
      'sections_total', jsonb_array_length(md.sections)),
    'copilot_log', coalesce((select jsonb_agg(jsonb_build_object('role', c.role, 'content', c.content, 'created_at', c.created_at) order by c.id)
       from (select * from public.copilot_messages c where c.student_id = sb.student_id and c.module_id = sb.module_id order by id desc limit 60) c), '[]'::jsonb));
end $$;

create or replace function public.review_submission(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.profiles := public._require(array['admin','reviewer']); sb public.submissions; md public.modules;
        dec text := p->>'decision'; st int := coalesce((p->>'stars')::int, 0); maxa int := coalesce((public._setting('max_attempts'))::int, 3); att int;
begin
  select * into sb from public.submissions where id = (p->>'submission_id')::uuid for update;
  if sb.id is null then raise exception 'Submission not found'; end if;
  if not public._can_see_student(m, sb.student_id) or sb.student_id = m.id then raise exception 'Student not assigned to you'; end if;
  if sb.status <> 'submitted' then raise exception 'This submission has already been reviewed'; end if;
  select * into md from public.modules where id = sb.module_id;
  if dec not in ('pass','conditional','not_yet') then raise exception 'Choose a decision'; end if;
  if length(trim(coalesce(p->>'feedback',''))) < 20 then raise exception 'Please write feedback for the student (at least a sentence or two)'; end if;
  if md.kind = 'module' then
    if dec = 'conditional' then raise exception 'Conditional pass is only for Star Gates'; end if;
    if dec = 'pass' and (st < 1 or st > md.stars_available) then raise exception 'A pass needs between 1 and % stars', md.stars_available; end if;
    if dec = 'not_yet' then st := 0; end if;
  else
    st := 0;
  end if;
  insert into public.reviews(submission_id, reviewer_id, scores, stars, decision, feedback, micro_defense)
  values (sb.id, m.id, coalesce(p->'scores','[]'::jsonb), st, dec, p->>'feedback', coalesce(p->'micro_defense','{}'::jsonb));
  update public.submissions set status = case when dec = 'pass' then 'passed' else 'returned' end where id = sb.id;
  select attempts into att from public.progress where student_id = sb.student_id and module_id = sb.module_id;
  update public.progress set
    status = case when dec = 'pass' then 'passed' when att >= maxa and dec = 'not_yet' then 'locked_out' else 'returned' end,
    stars = case when dec = 'pass' then st else 0 end,
    attempts = case when dec = 'conditional' then greatest(attempts - 1, 0) else attempts end,
    updated_at = now()
  where student_id = sb.student_id and module_id = sb.module_id;
  perform public._audit('review', md.code, jsonb_build_object('submission', sb.id, 'decision', dec, 'stars', st));
  return jsonb_build_object('ok', true);
end $$;

-- ---------- admin ----------
create or replace function public.admin_overview(p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.profiles := public._require(array['admin']);
begin
  return jsonb_build_object(
    'counts', jsonb_build_object(
      'students', (select count(*) from public.profiles where role = 'student' and is_active),
      'reviewers', (select count(*) from public.profiles where role = 'reviewer' and is_active),
      'admins', (select count(*) from public.profiles where role = 'admin' and is_active),
      'awaiting_review', (select count(*) from public.submissions where status = 'submitted'),
      'overdue_reviews', (select count(*) from public.submissions where status = 'submitted' and created_at < now() - interval '5 days'),
      'unassigned_students', (select count(*) from public.profiles s where s.role = 'student' and s.is_active
          and not exists (select 1 from public.reviewer_assignments a where a.student_id = s.id)),
      'open_resets', (select count(*) from public.password_reset_requests where status = 'open'),
      'open_alerts', (select count(*) from public.safeguarding_alerts where status = 'open'),
      'copilot_today', (select count(*) from public.copilot_messages where role = 'user' and created_at > date_trunc('day', now()))),
    'tiers', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'position', t.position, 'is_active', t.is_active,
        'students', (select count(*) from public.profiles s where s.tier_id = t.id and s.role = 'student'),
        'modules', (select count(*) from public.modules md where md.tier_id = t.id)) order by t.position) from public.tiers t), '[]'::jsonb),
    'resets', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'username', r.username, 'created_at', r.created_at,
        'user_id', (select id from public.profiles where username = r.username),
        'full_name', (select full_name from public.profiles where username = r.username)) order by r.created_at)
      from public.password_reset_requests r where r.status = 'open'), '[]'::jsonb),
    'alerts', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'student_id', a.student_id, 'excerpt', a.excerpt, 'created_at', a.created_at,
        'student_name', (select full_name from public.profiles where id = a.student_id)) order by a.created_at desc)
      from public.safeguarding_alerts a where a.status = 'open'), '[]'::jsonb),
    'recent', coalesce((select jsonb_agg(x) from (select jsonb_build_object('action', l.action, 'target', l.target, 'created_at', l.created_at,
        'actor', (select username from public.profiles where id = l.actor_id)) x from public.audit_log l order by l.id desc limit 20) q), '[]'::jsonb));
end $$;

create or replace function public.admin_list_users(p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.profiles := public._require(array['admin']); q text := lower(coalesce(p->>'q',''));
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'username', u.username, 'full_name', u.full_name, 'role', u.role,
      'tier_id', u.tier_id, 'email', u.email, 'is_active', u.is_active, 'must_change_password', u.must_change_password,
      'created_at', u.created_at, 'last_seen_at', u.last_seen_at,
      'reviewers', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'full_name', r.full_name)) from public.reviewer_assignments a
          join public.profiles r on r.id = a.reviewer_id where a.student_id = u.id), '[]'::jsonb),
      'students_assigned', (select count(*) from public.reviewer_assignments a where a.reviewer_id = u.id)) order by u.role, u.full_name)
    from public.profiles u
    where (p->>'role' is null or u.role = p->>'role') and (p->>'tier_id' is null or u.tier_id = p->>'tier_id')
      and (q = '' or lower(u.username) like '%'||q||'%' or lower(u.full_name) like '%'||q||'%')), '[]'::jsonb);
end $$;

create or replace function public.admin_update_user(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.profiles := public._require(array['admin']); u public.profiles;
begin
  select * into u from public.profiles where id = (p->>'id')::uuid;
  if u.id is null then raise exception 'User not found'; end if;
  if u.id = m.id and ((p ? 'role' and p->>'role' <> 'admin') or (p ? 'is_active' and not (p->>'is_active')::boolean)) then
    raise exception 'You cannot remove your own admin access'; end if;
  if p ? 'role' and p->>'role' not in ('admin','reviewer','student') then raise exception 'Unknown role'; end if;
  if p ? 'tier_id' and nullif(p->>'tier_id','') is not null and not exists (select 1 from public.tiers where id = p->>'tier_id') then
    raise exception 'Unknown tier'; end if;
  update public.profiles set
    full_name = coalesce(nullif(trim(p->>'full_name'),''), full_name),
    role = coalesce(p->>'role', role),
    tier_id = case when p ? 'tier_id' then nullif(p->>'tier_id','') else tier_id end,
    is_active = coalesce((p->>'is_active')::boolean, is_active)
  where id = u.id;
  perform public._audit('update_user', u.username, p - 'id');
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.admin_assign_reviewer(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.profiles := public._require(array['admin']); rv uuid := (p->>'reviewer_id')::uuid; sid uuid := (p->>'student_id')::uuid;
begin
  if not exists (select 1 from public.profiles where id = rv and role in ('reviewer','admin')) then raise exception 'Not a reviewer'; end if;
  if not exists (select 1 from public.profiles where id = sid and role = 'student') then raise exception 'Not a student'; end if;
  if coalesce((p->>'assign')::boolean, true) then
    insert into public.reviewer_assignments values (rv, sid) on conflict do nothing;
  else
    delete from public.reviewer_assignments where reviewer_id = rv and student_id = sid;
  end if;
  perform public._audit('assign_reviewer', sid::text, p);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.admin_reset_progress(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.profiles := public._require(array['admin']);
begin
  update public.progress set attempts = 0, status = case when status = 'locked_out' then 'returned' else status end
    where student_id = (p->>'student_id')::uuid and module_id = p->>'module_id';
  perform public._audit('reset_attempts', p->>'module_id', p);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.admin_resolve_reset(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.profiles := public._require(array['admin']);
begin
  update public.password_reset_requests set status = coalesce(p->>'status','done'), resolved_by = m.id, resolved_at = now()
    where id = (p->>'id')::bigint;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.admin_resolve_alert(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.profiles := public._require(array['admin']);
begin
  update public.safeguarding_alerts set status = 'resolved', note = left(coalesce(p->>'note',''),2000) where id = (p->>'id')::bigint;
  perform public._audit('resolve_alert', p->>'id', '{}'::jsonb);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.admin_audit(p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.profiles := public._require(array['admin']);
begin
  return coalesce((select jsonb_agg(x) from (select jsonb_build_object('id', l.id, 'action', l.action, 'target', l.target, 'details', l.details,
      'created_at', l.created_at, 'actor', (select username from public.profiles where id = l.actor_id)) x
    from public.audit_log l order by l.id desc limit 200) q), '[]'::jsonb);
end $$;

create or replace function public.admin_settings(p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.profiles := public._require(array['admin']); k text;
begin
  if p ? 'set' then
    for k in select jsonb_object_keys(p->'set') loop
      if k not in ('copilot_daily_limit','max_attempts','program_name') then raise exception 'Unknown setting %', k; end if;
      insert into public.settings values (k, p->'set'->k) on conflict (key) do update set value = excluded.value;
    end loop;
    perform public._audit('settings', '', p->'set');
  end if;
  return (select jsonb_object_agg(key, value) from public.settings);
end $$;

-- curriculum management (tiers and modules can be added without a redeploy)
create or replace function public.list_curriculum(p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.profiles := public._require(array['admin','reviewer']);
begin
  return jsonb_build_object('tiers', coalesce((select jsonb_agg(to_jsonb(t) order by t.position) from public.tiers t), '[]'::jsonb),
    'modules', coalesce((select jsonb_agg(jsonb_build_object('id', md.id, 'tier_id', md.tier_id, 'code', md.code, 'position', md.position,
       'kind', md.kind, 'arc', md.arc, 'title', md.title, 'summary', md.summary, 'stars_available', md.stars_available,
       'is_active', md.is_active, 'n_sections', jsonb_array_length(md.sections), 'n_criteria', jsonb_array_length(md.rubric->'criteria'))
       order by md.tier_id, md.position) from public.modules md where p->>'tier_id' is null or md.tier_id = p->>'tier_id'), '[]'::jsonb));
end $$;

create or replace function public.admin_get_module(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.profiles := public._require(array['admin']);
begin
  return (select to_jsonb(md) from public.modules md where id = p->>'id');
end $$;

create or replace function public.admin_upsert_tier(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.profiles := public._require(array['admin']); tid text := lower(regexp_replace(trim(coalesce(p->>'id','')), '[^a-z0-9_-]', '', 'gi'));
begin
  if tid = '' or length(tid) > 40 then raise exception 'Tier id must be letters, numbers, - or _'; end if;
  if trim(coalesce(p->>'name','')) = '' then raise exception 'Tier name is required'; end if;
  insert into public.tiers(id, name, position, tagline, description, pass_stars, is_active)
  values (tid, p->>'name', coalesce((p->>'position')::int, 0), coalesce(p->>'tagline',''), coalesce(p->>'description',''),
          coalesce((p->>'pass_stars')::int, 20), coalesce((p->>'is_active')::boolean, true))
  on conflict (id) do update set name = excluded.name, position = excluded.position, tagline = excluded.tagline,
    description = excluded.description, pass_stars = excluded.pass_stars, is_active = excluded.is_active;
  perform public._audit('upsert_tier', tid, p);
  return jsonb_build_object('ok', true, 'id', tid);
end $$;

create or replace function public.admin_delete_tier(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.profiles := public._require(array['admin']);
begin
  if exists (select 1 from public.profiles where tier_id = p->>'id') then raise exception 'Move the students in this tier first'; end if;
  if exists (select 1 from public.submissions s join public.modules md on md.id = s.module_id where md.tier_id = p->>'id') then
    raise exception 'This tier has submissions; deactivate it instead'; end if;
  delete from public.tiers where id = p->>'id';
  perform public._audit('delete_tier', p->>'id');
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.admin_upsert_module(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.profiles := public._require(array['admin']); mid text := coalesce(nullif(p->>'id',''),
          (p->>'tier_id') || '.' || regexp_replace(coalesce(p->>'code','M'), '[^A-Za-z0-9_-]', '', 'g'));
begin
  if not exists (select 1 from public.tiers where id = p->>'tier_id') then raise exception 'Unknown tier'; end if;
  if trim(coalesce(p->>'title','')) = '' or trim(coalesce(p->>'code','')) = '' then raise exception 'Code and title are required'; end if;
  if coalesce(p->>'kind','module') not in ('module','gate','info') then raise exception 'Kind must be module, gate or info'; end if;
  insert into public.modules(id, tier_id, code, position, kind, arc, title, summary, meta, sections, rubric, stars_available, is_active, updated_at)
  values (mid, p->>'tier_id', p->>'code', coalesce((p->>'position')::int, 999), coalesce(p->>'kind','module'), coalesce(p->>'arc',''),
          p->>'title', coalesce(p->>'summary',''), coalesce(p->'meta','[]'::jsonb), coalesce(p->'sections','[]'::jsonb),
          coalesce(p->'rubric','{"criteria":[]}'::jsonb),
          case when coalesce(p->>'kind','module') = 'module' then coalesce((p->>'stars_available')::int, 3) else 0 end,
          coalesce((p->>'is_active')::boolean, true), now())
  on conflict (id) do update set tier_id = excluded.tier_id, code = excluded.code, position = excluded.position, kind = excluded.kind,
    arc = excluded.arc, title = excluded.title, summary = excluded.summary,
    meta = case when p ? 'meta' then excluded.meta else modules.meta end,
    sections = case when p ? 'sections' then excluded.sections else modules.sections end,
    rubric = case when p ? 'rubric' then excluded.rubric else modules.rubric end,
    stars_available = excluded.stars_available, is_active = excluded.is_active, updated_at = now();
  perform public._audit('upsert_module', mid, jsonb_build_object('title', p->>'title'));
  return jsonb_build_object('ok', true, 'id', mid);
end $$;

create or replace function public.admin_delete_module(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.profiles := public._require(array['admin']);
begin
  if exists (select 1 from public.submissions where module_id = p->>'id') then raise exception 'This module has submissions; deactivate it instead'; end if;
  delete from public.modules where id = p->>'id';
  perform public._audit('delete_module', p->>'id');
  return jsonb_build_object('ok', true);
end $$;

-- ---------- service role only (called by Edge Functions with the service key) ----------
create or replace function public._require_service() returns void
language plpgsql stable as $$
begin
  if auth.role() <> 'service_role' then raise exception 'Service role only' using errcode = '42501'; end if;
end $$;

create or replace function public.svc_get_profile(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
begin perform public._require_service();
  return (select to_jsonb(x) from public.profiles x where id = (p->>'id')::uuid);
end $$;

create or replace function public.svc_create_profile(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
begin perform public._require_service();
  insert into public.profiles(id, username, full_name, role, tier_id, must_change_password)
  values ((p->>'id')::uuid, lower(p->>'username'), coalesce(p->>'full_name',''), p->>'role', nullif(p->>'tier_id',''), true);
  insert into public.audit_log(actor_id, action, target, details) values (nullif(p->>'actor_id','')::uuid, 'create_user', lower(p->>'username'),
    jsonb_build_object('role', p->>'role', 'tier_id', p->>'tier_id'));
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.svc_username_exists(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
begin perform public._require_service();
  return jsonb_build_object('exists', exists (select 1 from public.profiles where username = lower(p->>'username')));
end $$;

create or replace function public.svc_after_password_reset(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
begin perform public._require_service();
  update public.profiles set must_change_password = true where id = (p->>'id')::uuid;
  update public.password_reset_requests set status = 'done', resolved_by = nullif(p->>'actor_id','')::uuid, resolved_at = now()
    where status = 'open' and username = (select username from public.profiles where id = (p->>'id')::uuid);
  insert into public.audit_log(actor_id, action, target) values (nullif(p->>'actor_id','')::uuid, 'reset_password',
    (select username from public.profiles where id = (p->>'id')::uuid));
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.svc_copilot_context(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare st public.profiles; md public.modules; pr public.progress;
begin perform public._require_service();
  select * into st from public.profiles where id = (p->>'student_id')::uuid;
  select * into md from public.modules where id = p->>'module_id';
  -- only give Compass a module the student can actually open (own tier, unlocked); otherwise no module context
  if md.id is not null and (st.role <> 'student' or not exists (select 1 from jsonb_array_elements(public._student_modules(st.id)) x
      where x->>'id' = md.id and (x->>'can_view')::boolean)) then md := null; end if;
  select * into pr from public.progress where student_id = st.id and module_id = md.id;
  return jsonb_build_object(
    'student', jsonb_build_object('full_name', st.full_name, 'role', st.role, 'tier_id', st.tier_id, 'research', st.research,
      'tier_name', (select name from public.tiers where id = st.tier_id)),
    'module', case when md.id is null then null else jsonb_build_object('code', md.code, 'title', md.title, 'kind', md.kind, 'summary', md.summary,
      'sections', (select jsonb_agg(jsonb_build_object('title', s->>'title', 'html', left(s->>'html', 6000)))
                   from jsonb_array_elements(md.sections) s where coalesce(s->>'audience','all') = 'all'
                   and s->>'key' in ('why','outcomes','activities','deliverable','quality_gate','copilot'))) end,
    'progress', case when pr.student_id is null then null else jsonb_build_object('status', pr.status, 'draft', left(pr.draft_body, 6000)) end,
    'latest_feedback', (select r.feedback from public.reviews r join public.submissions s on s.id = r.submission_id
        where s.student_id = st.id and s.module_id = md.id order by r.created_at desc limit 1),
    'files', coalesce((select jsonb_agg(jsonb_build_object('name', u.name, 'text', left(u.extracted_text, 12000)))
        from public.uploads u where u.owner_id = st.id and u.id::text in (select jsonb_array_elements_text(coalesce(p->'upload_ids','[]'::jsonb)))), '[]'::jsonb),
    'history', coalesce((select jsonb_agg(jsonb_build_object('role', role, 'content', content) order by id)
        from (select * from public.copilot_messages where student_id = st.id and module_id is not distinct from md.id order by id desc limit 10) h), '[]'::jsonb),
    'used_today', (select count(*) from public.copilot_messages where student_id = st.id and role = 'user' and created_at > date_trunc('day', now())),
    'limit', public._setting('copilot_daily_limit'));
end $$;

create or replace function public.svc_log_copilot(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare new_id bigint; lim int := coalesce((public._setting('copilot_daily_limit'))::int, 30);
begin perform public._require_service();
  -- refund: the edge function removes the reserved question when no AI provider could answer
  if p ? 'delete_id' then
    delete from public.copilot_messages where id = (p->>'delete_id')::bigint and student_id = (p->>'student_id')::uuid and role = 'user';
    return jsonb_build_object('ok', true);
  end if;
  -- the daily limit is enforced here atomically (one lock per student), so parallel requests cannot overshoot it;
  -- safeguarding messages are always logged so the alert is never lost
  if p->>'role' = 'user' and not coalesce(p->'flags','[]'::jsonb) ? 'safeguarding' then
    perform pg_advisory_xact_lock(hashtext('copilot:' || (p->>'student_id')));
    if (select count(*) from public.copilot_messages where student_id = (p->>'student_id')::uuid and role = 'user'
        and created_at > date_trunc('day', now())) >= lim then
      raise exception 'Daily Compass limit reached';
    end if;
  end if;
  insert into public.copilot_messages(student_id, module_id, role, content, provider, flags)
  values ((p->>'student_id')::uuid, nullif(p->>'module_id',''), p->>'role', left(p->>'content', 20000), coalesce(p->>'provider',''), coalesce(p->'flags','[]'::jsonb))
  returning id into new_id;
  if jsonb_array_length(coalesce(p->'flags','[]'::jsonb)) > 0 and p->'flags' ? 'safeguarding' then
    insert into public.safeguarding_alerts(student_id, excerpt) values ((p->>'student_id')::uuid, left(p->>'content', 500));
  end if;
  return jsonb_build_object('ok', true, 'id', new_id);
end $$;

-- storage access checks (used by storage policies and the local test server)
create or replace function public.storage_can_write(object_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and is_active and not must_change_password and role = 'student')
     and split_part(object_name, '/', 1) = auth.uid()::text and object_name !~ '(\.\.|//|\\|[[:cntrl:]])' $$;

create or replace function public.storage_can_read(object_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select case when split_part(object_name, '/', 1) !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then false
    else exists (select 1 from public.profiles me where me.id = auth.uid() and me.is_active and not me.must_change_password
     and public._can_see_student(me, split_part(object_name, '/', 1)::uuid)) end $$;

-- ---------- grants ----------
-- One place decides who may call what. Re-run `select public._apply_function_grants();` after adding
-- functions (it runs again at the very end of this file, and reset_db.sh runs it after patch files).
--   anon + authenticated: ping, request_password_reset, self_reset_password only
--   service_role:          svc_* (edge functions)
--   nobody:                _internal helpers, and any function that does not start with a role check
--   authenticated:         every other function whose body calls public._require(...) / _require_session()
create or replace function public._apply_function_grants() returns void
language plpgsql set search_path = public as $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig, p.proname, p.prosrc from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public'
             and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')  -- skip extension functions
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.proname in ('ping','request_password_reset','self_reset_password','reset_with_recovery_code') then
      execute format('grant execute on function %s to anon, authenticated', f.sig);
    elsif f.proname like 'svc\_%' then
      execute format('grant execute on function %s to service_role', f.sig);
    elsif f.proname like '\_%' then
      null; -- internal helpers: no direct access (SECURITY DEFINER callers run them as the owner)
    elsif f.proname in ('storage_can_read','storage_can_write') then
      execute format('grant execute on function %s to authenticated', f.sig);  -- storage policies run as the caller
    elsif f.prosrc ~ 'public\._require(_session)?\(' then
      execute format('grant execute on function %s to authenticated', f.sig);
    else
      raise warning 'Function % has no public._require(...) role check: not granted to anyone', f.sig;
    end if;
  end loop;
end $$;
select public._apply_function_grants();
grant execute on function public._require_service() to service_role;

-- ===== merged from db/patch_admin.sql =====
-- =====================================================================
-- Admin area patch: extra read functions used by the admin console.
-- Safe to run more than once.
-- =====================================================================

-- All safeguarding alerts (open and resolved) with the student's name.
create or replace function public.admin_list_alerts(p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.profiles := public._require(array['admin']);
begin
  return coalesce((select jsonb_agg(x) from (
    select jsonb_build_object('id', a.id, 'student_id', a.student_id, 'excerpt', a.excerpt, 'status', a.status,
      'note', a.note, 'created_at', a.created_at,
      'student_name', s.full_name, 'username', s.username, 'tier_id', s.tier_id,
      'resolved_at', (select max(l.created_at) from public.audit_log l where l.action = 'resolve_alert' and l.target = a.id::text),
      'resolved_by', (select pr.username from public.audit_log l join public.profiles pr on pr.id = l.actor_id
                       where l.action = 'resolve_alert' and l.target = a.id::text order by l.id desc limit 1)) x
    from public.safeguarding_alerts a left join public.profiles s on s.id = a.student_id
    order by (a.status = 'open') desc, a.created_at desc
    limit 300) q), '[]'::jsonb);
end $$;

revoke all on function public.admin_list_alerts(jsonb) from public, anon;
grant execute on function public.admin_list_alerts(jsonb) to authenticated;

-- ===== merged from db/patch_reviewer.sql =====
-- Reviewer area additions (read-only helpers for the grading workspace).
-- reviewer_submission_extras{submission_id}: full reviews (with rubric scores and micro-defense) for every
-- version of the same student + module, the Compass log with safeguarding flags, and the number of
-- student-visible sections (so "sections read x of y" is fair to the student).

create or replace function public.reviewer_submission_extras(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.profiles := public._require(array['admin','reviewer']); sb public.submissions; md public.modules;
begin
  select * into sb from public.submissions where id = (p->>'submission_id')::uuid;
  if sb.id is null then raise exception 'Submission not found'; end if;
  if not public._can_see_student(m, sb.student_id) then raise exception 'Student not assigned to you'; end if;
  select * into md from public.modules where id = sb.module_id;
  return jsonb_build_object(
    'reviews', coalesce((select jsonb_agg(jsonb_build_object('submission_id', o.id, 'version', o.version,
        'stars', r.stars, 'decision', r.decision, 'feedback', r.feedback, 'scores', r.scores,
        'micro_defense', r.micro_defense, 'created_at', r.created_at,
        'reviewer', (select full_name from public.profiles where id = r.reviewer_id)) order by o.version desc, r.created_at desc)
      from public.submissions o join public.reviews r on r.submission_id = o.id
      where o.student_id = sb.student_id and o.module_id = sb.module_id), '[]'::jsonb),
    'copilot_log', coalesce((select jsonb_agg(jsonb_build_object('role', c.role, 'content', c.content, 'flags', c.flags,
        'created_at', c.created_at) order by c.id)
      from (select * from public.copilot_messages c where c.student_id = sb.student_id and c.module_id = sb.module_id
            order by id desc limit 80) c), '[]'::jsonb),
    'sections_student_total', (select count(*) from jsonb_array_elements(md.sections) s where coalesce(s->>'audience','all') = 'all'));
end $$;

revoke all on function public.reviewer_submission_extras(jsonb) from public, anon;
grant execute on function public.reviewer_submission_extras(jsonb) to authenticated;

-- ===== keep last: re-apply grants so functions merged above are covered too =====
select public._apply_function_grants();
