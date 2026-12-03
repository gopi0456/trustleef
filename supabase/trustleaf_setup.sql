-- =====================================================================
--  TrustLeaf - Supabase setup (run ONCE)
--  Supabase dashboard > SQL Editor > New query > paste all > Run
--  Safe to run again later: it only adds what is missing and refreshes the functions.
--
--  Every table starts with  trustleaf_  as you asked.
--  The app talks to the database only through the functions at the bottom.
--  The tables themselves are locked (row level security on, no direct access
--  for the public key), so nobody can read the user list or password hashes
--  with the publishable key.
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------- tables
create table if not exists public.trustleaf_users (
  id              uuid primary key default gen_random_uuid(),
  username        text not null unique,                 -- always lower-case
  full_name       text not null default '',
  password_hash   text not null,                        -- bcrypt, never the password
  role            text not null default 'user' check (role in ('user','admin')),
  disabled        boolean not null default false,       -- admin switch: account off
  expires_at      timestamptz,                          -- NULL = never expires
  created_at      timestamptz not null default now(),
  last_login_at   timestamptz,
  last_seen_at    timestamptz,
  app_version     text,
  failed_attempts int not null default 0,
  locked_until    timestamptz
);

create table if not exists public.trustleaf_sessions (
  token_hash   text primary key,                        -- sha256 of the token kept on the phone
  user_id      uuid not null references public.trustleaf_users(id) on delete cascade,
  device       text not null default '',
  created_at   timestamptz not null default now(),
  last_used_at timestamptz not null default now()
);
create index if not exists trustleaf_sessions_user on public.trustleaf_sessions(user_id);

-- one row per menu of "Popular tools" (the app adds new ones by itself)
create table if not exists public.trustleaf_tools (
  id             text primary key,
  name           text not null,
  grp            text not null default '',
  sort           int  not null default 100,
  enabled        boolean not null default true,         -- off = hidden for everybody except admin
  default_access boolean not null default true          -- what a user gets when the admin set nothing
);

-- per-user override: allowed = true / false.  No row = follow default_access
create table if not exists public.trustleaf_access (
  user_id uuid not null references public.trustleaf_users(id) on delete cascade,
  tool_id text not null references public.trustleaf_tools(id) on delete cascade,
  allowed boolean not null,
  primary key (user_id, tool_id)
);

-- app-wide settings: 'config' (sign-up rules) and 'release' (latest app version + download link)
create table if not exists public.trustleaf_settings (
  key        text primary key,
  value      jsonb not null,
  updated_at timestamptz not null default now()
);

-- lock the tables: nothing is reachable with the public key except through the functions
alter table public.trustleaf_users    enable row level security;
alter table public.trustleaf_sessions enable row level security;
alter table public.trustleaf_tools    enable row level security;
alter table public.trustleaf_access   enable row level security;
alter table public.trustleaf_settings enable row level security;
revoke all on public.trustleaf_users, public.trustleaf_sessions, public.trustleaf_tools,
              public.trustleaf_access, public.trustleaf_settings from anon, authenticated;

-- ---------------------------------------------------------------- seed data
insert into public.trustleaf_settings(key, value) values
  ('config',  '{"signup_months":1,"signup_open":true,"contact":""}'),
  ('release', '{"version":"","released_at":"","apk_url":"","notes":"","force":false}')
on conflict (key) do nothing;

insert into public.trustleaf_tools(id, name, grp, sort) values
  ('verify',         'Verify a signed PDF',      'Verify', 0),
  ('library',        'Find your document',       'Verify', 1),
  ('editor',         'Photo editor',             'Photo',  10),
  ('scan',           'Scan documents',           'PDF',    11),
  ('compress-pdf',   'Compress PDF',             'PDF',    12),
  ('pdf-to-jpg',     'PDF to JPG',               'PDF',    13),
  ('jpg-to-pdf',     'JPG to PDF',               'PDF',    14),
  ('exam-photo',     'Exam photo & signature',   'Photo',  15),
  ('photo-bg',       'Photo background',         'Photo',  16),
  ('signature',      'Clean up a signature',     'Photo',  17),
  ('passport-sheet', 'Passport photo sheet',     'Photo',  18),
  ('compress-image', 'Compress image',           'Image',  19),
  ('resize-image',   'Resize image',             'Image',  20),
  ('convert-jpg',    'Convert to JPG',           'Image',  21)
on conflict (id) do nothing;

-- The admin account.  Username rathnam. The password is stored only as a bcrypt hash. Change it in Profile after the first login.
insert into public.trustleaf_users(username, full_name, password_hash, role, expires_at)
values ('rathnam', 'Admin', '$2a$10$r4Sj/.wI/oxOe.iSCQCIIu5YDAYiLJDFoo4D9kqoqLXc2uBU6/u3S', 'admin', null)
on conflict (username) do nothing;

-- public storage bucket for the app (APK) downloads
insert into storage.buckets (id, name, public) values ('trustleaf-apps', 'trustleaf-apps', true)
on conflict (id) do nothing;

-- ---------------------------------------------------------------- internal helpers
-- (not callable from the app)
create or replace function public.trustleaf_uid(p_token text) returns uuid
language sql security definer set search_path = public, extensions as $$
  select s.user_id
  from public.trustleaf_sessions s
  join public.trustleaf_users u on u.id = s.user_id
  where s.token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')
    and not u.disabled
    and s.last_used_at > now() - interval '90 days'
  limit 1;
$$;

create or replace function public.trustleaf_admin_uid(p_token text) returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare v uuid;
begin
  select u.id into v
  from public.trustleaf_sessions s
  join public.trustleaf_users u on u.id = s.user_id
  where s.token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')
    and not u.disabled and u.role = 'admin'
    and s.last_used_at > now() - interval '90 days';
  if v is null then raise exception 'not_admin'; end if;
  return v;
end $$;

create or replace function public.trustleaf_new_session(p_uid uuid, p_device text) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare tok text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  insert into public.trustleaf_sessions(token_hash, user_id, device)
  values (encode(extensions.digest(tok, 'sha256'), 'hex'), p_uid, left(coalesce(p_device, ''), 80));
  return tok;
end $$;

create or replace function public.trustleaf_build_me(p_uid uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare u public.trustleaf_users; act boolean; tl jsonb;
begin
  select * into u from public.trustleaf_users where id = p_uid;
  act := u.role = 'admin' or u.expires_at is null or u.expires_at > now();
  select coalesce(jsonb_agg(t.id order by t.sort, t.id), '[]'::jsonb) into tl
  from public.trustleaf_tools t
  left join public.trustleaf_access a on a.tool_id = t.id and a.user_id = u.id
  where act and (u.role = 'admin' or (t.enabled and coalesce(a.allowed, t.default_access)));
  return jsonb_build_object(
    'user', jsonb_build_object('id', u.id, 'username', u.username, 'full_name', u.full_name,
                               'role', u.role, 'expires_at', u.expires_at, 'created_at', u.created_at),
    'server_time', now(),
    'active', act,
    'tools', tl,
    'release', (select value from public.trustleaf_settings where key = 'release'),
    'config',  (select value from public.trustleaf_settings where key = 'config'));
end $$;

revoke execute on function public.trustleaf_uid(text), public.trustleaf_admin_uid(text),
  public.trustleaf_new_session(uuid, text), public.trustleaf_build_me(uuid)
  from public, anon, authenticated;

-- ---------------------------------------------------------------- public (before login)
create or replace function public.trustleaf_public_info() returns jsonb
language sql security definer set search_path = public, extensions as $$
  select jsonb_build_object(
    'release', (select value from public.trustleaf_settings where key = 'release'),
    'config',  (select value from public.trustleaf_settings where key = 'config'),
    'server_time', now());
$$;

-- Register.  Everybody who registers is a normal user with `signup_months` (default 1) month of access.
create or replace function public.trustleaf_register(p_username text, p_password text,
                                                     p_full_name text default '', p_device text default '')
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  un text := lower(trim(coalesce(p_username, '')));
  cfg jsonb; v_id uuid; months int;
begin
  if un !~ '^[a-z0-9._-]{3,24}$' then raise exception 'bad_username'; end if;
  if length(coalesce(p_password, '')) < 6 then raise exception 'weak_password'; end if;
  select value into cfg from public.trustleaf_settings where key = 'config';
  if exists (select 1 from public.trustleaf_users where username = un) then raise exception 'username_taken'; end if;
  if coalesce((cfg ->> 'signup_open')::boolean, true) = false then raise exception 'signup_closed'; end if;
  months := coalesce((cfg ->> 'signup_months')::int, 1);
  insert into public.trustleaf_users(username, full_name, password_hash, role, expires_at, last_login_at)
  values (un, left(trim(coalesce(p_full_name, '')), 60),
          extensions.crypt(p_password, extensions.gen_salt('bf')),
          'user', now() + make_interval(months => months), now())
  returning id into v_id;
  return jsonb_build_object('token', public.trustleaf_new_session(v_id, p_device)) || public.trustleaf_build_me(v_id);
exception when unique_violation then
  raise exception 'username_taken';
end $$;

-- Login.  Failures are RETURNED (not raised) so the attempt counter is really saved.
create or replace function public.trustleaf_login(p_username text, p_password text, p_device text default '')
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare u public.trustleaf_users; un text := lower(trim(coalesce(p_username, '')));
begin
  select * into u from public.trustleaf_users where username = un;
  if not found then
    perform pg_sleep(0.4);
    return jsonb_build_object('error', 'bad_login');
  end if;
  if u.locked_until is not null and u.locked_until > now() then
    return jsonb_build_object('error', 'locked');
  end if;
  if u.password_hash <> extensions.crypt(coalesce(p_password, ''), u.password_hash) then
    update public.trustleaf_users
       set failed_attempts = case when failed_attempts + 1 >= 6 then 0 else failed_attempts + 1 end,
           locked_until    = case when failed_attempts + 1 >= 6 then now() + interval '10 minutes' else null end
     where id = u.id;
    perform pg_sleep(0.4);
    return jsonb_build_object('error', 'bad_login');
  end if;
  if u.disabled then return jsonb_build_object('error', 'account_disabled'); end if;
  update public.trustleaf_users set failed_attempts = 0, locked_until = null, last_login_at = now() where id = u.id;
  return jsonb_build_object('token', public.trustleaf_new_session(u.id, p_device)) || public.trustleaf_build_me(u.id);
end $$;

-- ---------------------------------------------------------------- signed-in user
create or replace function public.trustleaf_me(p_token text, p_version text default null) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare v uuid := public.trustleaf_uid(p_token);
begin
  if v is null then raise exception 'invalid_session'; end if;
  update public.trustleaf_users set last_seen_at = now(), app_version = coalesce(left(p_version, 20), app_version) where id = v;
  update public.trustleaf_sessions set last_used_at = now()
   where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex');
  return public.trustleaf_build_me(v);
end $$;

create or replace function public.trustleaf_logout(p_token text) returns void
language sql security definer set search_path = public, extensions as $$
  delete from public.trustleaf_sessions where token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex');
$$;

create or replace function public.trustleaf_change_password(p_token text, p_old text, p_new text) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare v uuid := public.trustleaf_uid(p_token); u public.trustleaf_users;
begin
  if v is null then raise exception 'invalid_session'; end if;
  if length(coalesce(p_new, '')) < 6 then raise exception 'weak_password'; end if;
  select * into u from public.trustleaf_users where id = v;
  if u.password_hash <> extensions.crypt(coalesce(p_old, ''), u.password_hash) then raise exception 'bad_old_password'; end if;
  update public.trustleaf_users set password_hash = extensions.crypt(p_new, extensions.gen_salt('bf')) where id = v;
  delete from public.trustleaf_sessions
   where user_id = v and token_hash <> encode(extensions.digest(p_token, 'sha256'), 'hex');
end $$;

-- ---------------------------------------------------------------- admin
create or replace function public.trustleaf_admin_users(p_token text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public.trustleaf_admin_uid(p_token);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', u.id, 'username', u.username, 'full_name', u.full_name, 'role', u.role, 'disabled', u.disabled,
      'expires_at', u.expires_at, 'created_at', u.created_at, 'last_login_at', u.last_login_at,
      'last_seen_at', u.last_seen_at, 'app_version', u.app_version,
      'overrides', coalesce((select jsonb_object_agg(a.tool_id, a.allowed) from public.trustleaf_access a where a.user_id = u.id), '{}'::jsonb))
      order by u.created_at desc)
    from public.trustleaf_users u), '[]'::jsonb);
end $$;

create or replace function public.trustleaf_admin_create_user(p_token text, p_username text, p_password text,
                                                              p_full_name text default '', p_role text default 'user',
                                                              p_expires_at timestamptz default null) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare un text := lower(trim(coalesce(p_username, ''))); v_id uuid; cfg jsonb; months int;
begin
  perform public.trustleaf_admin_uid(p_token);
  if un !~ '^[a-z0-9._-]{3,24}$' then raise exception 'bad_username'; end if;
  if length(coalesce(p_password, '')) < 6 then raise exception 'weak_password'; end if;
  if exists (select 1 from public.trustleaf_users where username = un) then raise exception 'username_taken'; end if;
  select value into cfg from public.trustleaf_settings where key = 'config';
  months := coalesce((cfg ->> 'signup_months')::int, 1);
  insert into public.trustleaf_users(username, full_name, password_hash, role, expires_at)
  values (un, left(trim(coalesce(p_full_name, '')), 60), extensions.crypt(p_password, extensions.gen_salt('bf')),
          case when p_role = 'admin' then 'admin' else 'user' end,
          case when p_role = 'admin' then null else coalesce(p_expires_at, now() + make_interval(months => months)) end)
  returning id into v_id;
  return jsonb_build_object('id', v_id);
end $$;

-- patch keys: full_name, disabled, role, expires_at (null = never expires)
create or replace function public.trustleaf_admin_update_user(p_token text, p_id uuid, p_patch jsonb) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare me uuid := public.trustleaf_admin_uid(p_token);
begin
  if p_id = me and (p_patch ? 'disabled' and (p_patch ->> 'disabled')::boolean or p_patch ? 'role' and p_patch ->> 'role' <> 'admin') then
    raise exception 'cannot_self';
  end if;
  if p_patch ? 'full_name' then update public.trustleaf_users set full_name = left(trim(p_patch ->> 'full_name'), 60) where id = p_id; end if;
  if p_patch ? 'disabled'  then update public.trustleaf_users set disabled = (p_patch ->> 'disabled')::boolean where id = p_id; end if;
  if p_patch ? 'role'      then update public.trustleaf_users set role = case when p_patch ->> 'role' = 'admin' then 'admin' else 'user' end where id = p_id; end if;
  if p_patch ? 'expires_at' then
    update public.trustleaf_users
       set expires_at = case when jsonb_typeof(p_patch -> 'expires_at') = 'null' then null else (p_patch ->> 'expires_at')::timestamptz end
     where id = p_id;
  end if;
  if p_patch ? 'disabled' and (p_patch ->> 'disabled')::boolean then
    delete from public.trustleaf_sessions where user_id = p_id;
  end if;
end $$;

-- add months from today (or from the current expiry if it is still in the future)
create or replace function public.trustleaf_admin_extend(p_token text, p_id uuid, p_months int) returns timestamptz
language plpgsql security definer set search_path = public, extensions as $$
declare r timestamptz;
begin
  perform public.trustleaf_admin_uid(p_token);
  update public.trustleaf_users
     set expires_at = greatest(coalesce(expires_at, now()), now()) + make_interval(months => greatest(p_months, 1))
   where id = p_id returning expires_at into r;
  return r;
end $$;

create or replace function public.trustleaf_admin_set_password(p_token text, p_id uuid, p_new text) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public.trustleaf_admin_uid(p_token);
  if length(coalesce(p_new, '')) < 6 then raise exception 'weak_password'; end if;
  update public.trustleaf_users set password_hash = extensions.crypt(p_new, extensions.gen_salt('bf')),
         failed_attempts = 0, locked_until = null where id = p_id;
  delete from public.trustleaf_sessions where user_id = p_id;      -- signs that user out everywhere
end $$;

create or replace function public.trustleaf_admin_delete_user(p_token text, p_id uuid) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare me uuid := public.trustleaf_admin_uid(p_token);
begin
  if p_id = me then raise exception 'cannot_self'; end if;
  delete from public.trustleaf_users where id = p_id;
end $$;

-- p_allowed: true / false = explicit choice, NULL = back to the menu's default
create or replace function public.trustleaf_admin_set_access(p_token text, p_user uuid, p_tool text, p_allowed boolean) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public.trustleaf_admin_uid(p_token);
  if p_allowed is null then
    delete from public.trustleaf_access where user_id = p_user and tool_id = p_tool;
  else
    insert into public.trustleaf_access(user_id, tool_id, allowed) values (p_user, p_tool, p_allowed)
    on conflict (user_id, tool_id) do update set allowed = excluded.allowed;
  end if;
end $$;

create or replace function public.trustleaf_admin_reset_access(p_token text, p_user uuid) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public.trustleaf_admin_uid(p_token);
  delete from public.trustleaf_access where user_id = p_user;
end $$;

create or replace function public.trustleaf_admin_tools(p_token text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public.trustleaf_admin_uid(p_token);
  return coalesce((select jsonb_agg(to_jsonb(t) order by t.sort, t.id) from public.trustleaf_tools t), '[]'::jsonb);
end $$;

-- The app sends its own menu list; menus that are not in the table yet are added (default: allowed).
create or replace function public.trustleaf_admin_sync_tools(p_token text, p_tools jsonb) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare t jsonb;
begin
  perform public.trustleaf_admin_uid(p_token);
  for t in select * from jsonb_array_elements(p_tools) loop
    insert into public.trustleaf_tools(id, name, grp, sort)
    values (t ->> 'id', left(t ->> 'name', 80), left(coalesce(t ->> 'grp', ''), 30), coalesce((t ->> 'sort')::int, 100))
    on conflict (id) do update set name = excluded.name, grp = excluded.grp, sort = excluded.sort;
  end loop;
end $$;

create or replace function public.trustleaf_admin_update_tool(p_token text, p_id text, p_patch jsonb) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public.trustleaf_admin_uid(p_token);
  if p_patch ? 'enabled'        then update public.trustleaf_tools set enabled        = (p_patch ->> 'enabled')::boolean        where id = p_id; end if;
  if p_patch ? 'default_access' then update public.trustleaf_tools set default_access = (p_patch ->> 'default_access')::boolean where id = p_id; end if;
end $$;

-- keys: 'release' (version, released_at, apk_url, notes, force) and 'config' (signup_months, signup_open, contact)
create or replace function public.trustleaf_admin_set_setting(p_token text, p_key text, p_value jsonb) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public.trustleaf_admin_uid(p_token);
  if p_key not in ('release', 'config') then raise exception 'bad_setting'; end if;
  insert into public.trustleaf_settings(key, value) values (p_key, p_value)
  on conflict (key) do update set value = excluded.value, updated_at = now();
end $$;

-- ---------------------------------------------------------------- who may call what
revoke execute on function
  public.trustleaf_public_info(), public.trustleaf_register(text, text, text, text), public.trustleaf_login(text, text, text),
  public.trustleaf_me(text, text), public.trustleaf_logout(text), public.trustleaf_change_password(text, text, text),
  public.trustleaf_admin_users(text), public.trustleaf_admin_create_user(text, text, text, text, text, timestamptz),
  public.trustleaf_admin_update_user(text, uuid, jsonb), public.trustleaf_admin_extend(text, uuid, int),
  public.trustleaf_admin_set_password(text, uuid, text), public.trustleaf_admin_delete_user(text, uuid),
  public.trustleaf_admin_set_access(text, uuid, text, boolean), public.trustleaf_admin_reset_access(text, uuid),
  public.trustleaf_admin_tools(text), public.trustleaf_admin_sync_tools(text, jsonb),
  public.trustleaf_admin_update_tool(text, text, jsonb), public.trustleaf_admin_set_setting(text, text, jsonb)
  from public;
grant execute on function
  public.trustleaf_public_info(), public.trustleaf_register(text, text, text, text), public.trustleaf_login(text, text, text),
  public.trustleaf_me(text, text), public.trustleaf_logout(text), public.trustleaf_change_password(text, text, text),
  public.trustleaf_admin_users(text), public.trustleaf_admin_create_user(text, text, text, text, text, timestamptz),
  public.trustleaf_admin_update_user(text, uuid, jsonb), public.trustleaf_admin_extend(text, uuid, int),
  public.trustleaf_admin_set_password(text, uuid, text), public.trustleaf_admin_delete_user(text, uuid),
  public.trustleaf_admin_set_access(text, uuid, text, boolean), public.trustleaf_admin_reset_access(text, uuid),
  public.trustleaf_admin_tools(text), public.trustleaf_admin_sync_tools(text, jsonb),
  public.trustleaf_admin_update_tool(text, text, jsonb), public.trustleaf_admin_set_setting(text, text, jsonb)
  to anon, authenticated;

-- make PostgREST notice the new functions straight away
notify pgrst, 'reload schema';
