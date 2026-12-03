-- TrustLeaf setup, part 3 of 3: admin functions and permissions
-- Run parts 1, 2, 3 in this order (or run trustleaf_setup.sql once, which has all three).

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
