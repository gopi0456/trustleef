-- TrustLeaf update 1.7.2: APK upload from the admin panel, menus that stay open after
-- the period ends, and bulk menu access. Run ONCE in Supabase > SQL Editor (safe to repeat).
-- Run trustleaf_update_1_7_1_messages.sql first if you have not.

-- ---- menus that can stay open after access ends -------------------------------------
alter table public.trustleaf_tools  add column if not exists after_expiry boolean not null default false;
alter table public.trustleaf_access add column if not exists keep boolean;
alter table public.trustleaf_access alter column allowed drop not null;

-- ---- what the app is told about the signed-in user ----------------------------------
create or replace function public.trustleaf_build_me(p_uid uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare u public.trustleaf_users; act boolean; tl jsonb; tl_after jsonb;
begin
  select * into u from public.trustleaf_users where id = p_uid;
  act := u.role = 'admin' or u.expires_at is null or u.expires_at > now();
  -- menus open while the period runs
  select coalesce(jsonb_agg(t.id order by t.sort, t.id), '[]'::jsonb) into tl
  from public.trustleaf_tools t
  left join public.trustleaf_access a on a.tool_id = t.id and a.user_id = u.id
  where u.role = 'admin' or (act and t.enabled and coalesce(a.allowed, t.default_access));
  -- menus that stay open after the period ends
  select coalesce(jsonb_agg(t.id order by t.sort, t.id), '[]'::jsonb) into tl_after
  from public.trustleaf_tools t
  left join public.trustleaf_access a on a.tool_id = t.id and a.user_id = u.id
  where u.role = 'admin' or (t.enabled and coalesce(a.keep, t.after_expiry));
  if not act then tl := tl_after; end if;
  return jsonb_build_object(
    'user', jsonb_build_object('id', u.id, 'username', u.username, 'full_name', u.full_name,
                               'role', u.role, 'expires_at', u.expires_at, 'created_at', u.created_at),
    'server_time', now(),
    'active', act,
    'tools', tl,
    'tools_after', tl_after,
    'release', (select value from public.trustleaf_settings where key = 'release'),
    'config',  (select value from public.trustleaf_settings where key = 'config'));
end $$;
revoke execute on function public.trustleaf_build_me(uuid) from public, anon, authenticated;

-- ---- admin: user list now also reports "after expiry" choices ------------------------
create or replace function public.trustleaf_admin_users(p_token text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public.trustleaf_admin_uid(p_token);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', u.id, 'username', u.username, 'full_name', u.full_name, 'role', u.role, 'disabled', u.disabled,
      'expires_at', u.expires_at, 'created_at', u.created_at, 'last_login_at', u.last_login_at,
      'last_seen_at', u.last_seen_at, 'app_version', u.app_version,
      'overrides', coalesce((select jsonb_object_agg(a.tool_id, a.allowed) from public.trustleaf_access a where a.user_id = u.id and a.allowed is not null), '{}'::jsonb),
      'keeps',     coalesce((select jsonb_object_agg(a.tool_id, a.keep)    from public.trustleaf_access a where a.user_id = u.id and a.keep is not null), '{}'::jsonb))
      order by u.created_at desc)
    from public.trustleaf_users u), '[]'::jsonb);
end $$;

-- one menu for one user (null = back to the standard setting)
create or replace function public.trustleaf_admin_set_access(p_token text, p_user uuid, p_tool text, p_allowed boolean) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public.trustleaf_admin_uid(p_token);
  insert into public.trustleaf_access(user_id, tool_id, allowed) values (p_user, p_tool, p_allowed)
  on conflict (user_id, tool_id) do update set allowed = excluded.allowed;
  delete from public.trustleaf_access where user_id = p_user and tool_id = p_tool and allowed is null and keep is null;
end $$;

-- "stays open after the period ends" for one user (null = follow the menu's standard)
create or replace function public.trustleaf_admin_set_keep(p_token text, p_user uuid, p_tool text, p_keep boolean) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public.trustleaf_admin_uid(p_token);
  insert into public.trustleaf_access(user_id, tool_id, keep) values (p_user, p_tool, p_keep)
  on conflict (user_id, tool_id) do update set keep = excluded.keep;
  delete from public.trustleaf_access where user_id = p_user and tool_id = p_tool and allowed is null and keep is null;
end $$;

-- every menu on / off for one user
create or replace function public.trustleaf_admin_set_access_many(p_token text, p_user uuid, p_allowed boolean) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public.trustleaf_admin_uid(p_token);
  insert into public.trustleaf_access(user_id, tool_id, allowed)
  select p_user, t.id, p_allowed from public.trustleaf_tools t
  on conflict (user_id, tool_id) do update set allowed = excluded.allowed;
end $$;

-- one menu for ALL normal users: p_what = 'allowed' or 'keep'; p_value null = back to standard
create or replace function public.trustleaf_admin_set_tool_all(p_token text, p_tool text, p_what text, p_value boolean) returns int
language plpgsql security definer set search_path = public, extensions as $$
declare n int;
begin
  perform public.trustleaf_admin_uid(p_token);
  if p_what not in ('allowed', 'keep') then raise exception 'bad_setting'; end if;
  if p_what = 'allowed' then
    insert into public.trustleaf_access(user_id, tool_id, allowed)
    select u.id, p_tool, p_value from public.trustleaf_users u where u.role <> 'admin'
    on conflict (user_id, tool_id) do update set allowed = excluded.allowed;
  else
    insert into public.trustleaf_access(user_id, tool_id, keep)
    select u.id, p_tool, p_value from public.trustleaf_users u where u.role <> 'admin'
    on conflict (user_id, tool_id) do update set keep = excluded.keep;
  end if;
  get diagnostics n = row_count;
  delete from public.trustleaf_access where tool_id = p_tool and allowed is null and keep is null;
  return n;
end $$;

-- menu settings: add "after_expiry"
create or replace function public.trustleaf_admin_update_tool(p_token text, p_id text, p_patch jsonb) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public.trustleaf_admin_uid(p_token);
  if p_patch ? 'enabled'        then update public.trustleaf_tools set enabled        = (p_patch ->> 'enabled')::boolean        where id = p_id; end if;
  if p_patch ? 'default_access' then update public.trustleaf_tools set default_access = (p_patch ->> 'default_access')::boolean where id = p_id; end if;
  if p_patch ? 'after_expiry'   then update public.trustleaf_tools set after_expiry   = (p_patch ->> 'after_expiry')::boolean   where id = p_id; end if;
end $$;

-- ---- APK upload from the admin panel -------------------------------------------------
-- The admin asks for a short-lived upload ticket; the storage rule below accepts an upload
-- only into  apk/<ticket>/<file>.apk  while that ticket is valid. Nobody else can upload,
-- and nothing can be overwritten or deleted through the app key.
create table if not exists public.trustleaf_upload_tickets (
  code       text primary key,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
alter table public.trustleaf_upload_tickets enable row level security;
revoke all on public.trustleaf_upload_tickets from anon, authenticated;

create or replace function public.trustleaf_admin_upload_ticket(p_token text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare c text := encode(extensions.gen_random_bytes(16), 'hex');
begin
  perform public.trustleaf_admin_uid(p_token);
  delete from public.trustleaf_upload_tickets where expires_at < now();
  insert into public.trustleaf_upload_tickets(code, expires_at) values (c, now() + interval '15 minutes');
  return jsonb_build_object('code', c, 'bucket', 'trustleaf-apps', 'folder', 'apk/' || c || '/');
end $$;

create or replace function public.trustleaf_upload_ok(p_name text) returns boolean
language sql stable security definer set search_path = public, extensions as $$
  select split_part(p_name, '/', 1) = 'apk'
     and split_part(p_name, '/', 4) = ''
     and split_part(p_name, '/', 3) ~ '^[A-Za-z0-9._-]{1,80}\.apk$'
     and exists (select 1 from public.trustleaf_upload_tickets t
                 where t.code = split_part(p_name, '/', 2) and t.expires_at > now());
$$;

update storage.buckets set public = true, file_size_limit = 209715200 where id = 'trustleaf-apps';

do $$ begin
  if to_regclass('storage.objects') is not null then
    drop policy if exists trustleaf_apps_ticket_upload on storage.objects;
    create policy trustleaf_apps_ticket_upload on storage.objects for insert to anon, authenticated
      with check (bucket_id = 'trustleaf-apps' and public.trustleaf_upload_ok(name));
  end if;
end $$;

-- ---- who may call what -----------------------------------------------------------------
revoke execute on function
  public.trustleaf_admin_users(text), public.trustleaf_admin_set_access(text, uuid, text, boolean),
  public.trustleaf_admin_set_keep(text, uuid, text, boolean), public.trustleaf_admin_set_access_many(text, uuid, boolean),
  public.trustleaf_admin_set_tool_all(text, text, text, boolean), public.trustleaf_admin_update_tool(text, text, jsonb),
  public.trustleaf_admin_upload_ticket(text), public.trustleaf_upload_ok(text) from public;
grant execute on function
  public.trustleaf_admin_users(text), public.trustleaf_admin_set_access(text, uuid, text, boolean),
  public.trustleaf_admin_set_keep(text, uuid, text, boolean), public.trustleaf_admin_set_access_many(text, uuid, boolean),
  public.trustleaf_admin_set_tool_all(text, text, text, boolean), public.trustleaf_admin_update_tool(text, text, jsonb),
  public.trustleaf_admin_upload_ticket(text), public.trustleaf_upload_ok(text) to anon, authenticated;

notify pgrst, 'reload schema';
