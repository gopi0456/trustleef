-- TrustLeaf setup, part 2 of 3: sign in, register and user functions
-- Run parts 1, 2, 3 in this order (or run trustleaf_setup.sql once, which has all three).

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

