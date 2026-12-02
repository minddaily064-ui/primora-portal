-- LOCAL TESTING ONLY. Recreates the small part of Supabase that the portal relies on.
-- Never run this on a real Supabase project (it already has all of this).
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
grant usage on schema extensions to anon, authenticated, service_role;
-- stand-in for Supabase's "http" extension (pgsql-http): same types and signatures, never touches the network
do $$ begin
  if not exists (select 1 from pg_type t join pg_namespace n on n.oid=t.typnamespace where n.nspname='extensions' and t.typname='http_header') then
    create type extensions.http_header as (field varchar, value varchar);
    create type extensions.http_request as (method text, uri varchar, headers extensions.http_header[], content_type varchar, content varchar);
    create type extensions.http_response as (status integer, content_type varchar, headers extensions.http_header[], content varchar);
  end if;
end $$;
create or replace function extensions.http_header(field varchar, value varchar) returns extensions.http_header
language sql immutable as $$ select row(field, value)::extensions.http_header $$;
create or replace function extensions.http_set_curlopt(curlopt varchar, value varchar) returns boolean language sql as $$ select true $$;
create table if not exists extensions.http_log (id serial, req extensions.http_request, at timestamptz default now());
create or replace function extensions.http(request extensions.http_request) returns extensions.http_response
language plpgsql as $$
begin
  insert into extensions.http_log(req) values (request);
  if request.uri like 'https://api.groq.com/%' and (request.content::jsonb->>'model') = 'openai/gpt-oss-120b' then
    return row(429, 'application/json', null::extensions.http_header[], '{"error":{"message":"rate limited (local stub)"}}')::extensions.http_response;
  elsif request.uri like 'https://api.groq.com/%' then
    return row(200, 'application/json', null::extensions.http_header[], jsonb_build_object('choices', jsonb_build_array(jsonb_build_object('message',
      jsonb_build_object('content', '- (Local stub) answered by ' || (request.content::jsonb->>'model') || E'\n- **Your next step:** test passed.'))))::text)::extensions.http_response;
  end if;
  return row(500, 'text/plain', null::extensions.http_header[], 'stub: unknown host')::extensions.http_response;
end $$;
do $$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if;
end $$;
create schema if not exists auth;
create table if not exists auth.users (
  id uuid primary key default gen_random_uuid(),
  instance_id uuid, aud varchar(255), role varchar(255), email_confirmed_at timestamptz,
  raw_app_meta_data jsonb, confirmation_token varchar(255), recovery_token varchar(255), email_change_token_new varchar(255),
  email_change varchar(255), email_change_token_current varchar(255) default '', phone_change text default '',
  phone_change_token varchar(255) default '', reauthentication_token varchar(255) default '',
  email text unique not null,
  encrypted_password text not null,
  raw_user_meta_data jsonb default '{}'::jsonb,
  banned_until timestamptz,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
create table if not exists auth.identities (
  id uuid primary key default gen_random_uuid(), provider_id text not null, user_id uuid not null references auth.users(id) on delete cascade,
  identity_data jsonb not null, provider text not null, last_sign_in_at timestamptz, created_at timestamptz, updated_at timestamptz,
  unique (provider_id, provider));
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claims', true)::jsonb->>'sub','')::uuid $$;
create or replace function auth.role() returns text language sql stable as $$
  select coalesce(current_setting('request.jwt.claims', true)::jsonb->>'role','anon') $$;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid(), auth.role() to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;
