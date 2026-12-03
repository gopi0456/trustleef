-- TrustLeaf update 1.8.0: usage counts stored online (overall, per user, per menu, per document type)
-- and a history of each user's activity. Run ONCE in Supabase > SQL Editor (safe to repeat).
-- Run the 1.7.1 and 1.7.2 update files first if you have not.
-- Only counts and menu / document-type names are stored. Nothing from inside a document is kept.

create table if not exists public.trustleaf_events (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references public.trustleaf_users(id) on delete cascade,
  kind       text not null check (kind in ('check', 'copy', 'tool')),
  tool       text,            -- menu id for kind = tool
  doc_type   text,            -- document type for kind = check
  result     text check (result in ('valid', 'invalid', 'unsigned', 'error')),
  n          int  not null default 1,
  created_at timestamptz not null default now()
);
create index if not exists trustleaf_events_user_idx on public.trustleaf_events(user_id, created_at desc);
create index if not exists trustleaf_events_kind_idx on public.trustleaf_events(kind, created_at);
alter table public.trustleaf_events enable row level security;
revoke all on public.trustleaf_events from anon, authenticated;

-- the app sends its queued events here (a signed-in user, up to 50 at a time)
create or replace function public.trustleaf_log_events(p_token text, p_events jsonb) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare uid uuid := public.trustleaf_uid(p_token); e jsonb; k text; r text; t timestamptz; c int := 0;
begin
  if uid is null then raise exception 'invalid_session'; end if;
  if jsonb_typeof(p_events) <> 'array' then raise exception 'bad_events'; end if;
  for e in select * from jsonb_array_elements(p_events) limit 50 loop
    k := e ->> 'k';
    if k not in ('check', 'copy', 'tool') then continue; end if;
    r := e ->> 'r';
    if r is not null and r not in ('valid', 'invalid', 'unsigned', 'error') then r := null; end if;
    begin t := (e ->> 'at')::timestamptz; exception when others then t := now(); end;
    if t is null or t > now() or t < now() - interval '7 days' then t := now(); end if;
    insert into public.trustleaf_events(user_id, kind, tool, doc_type, result, n, created_at)
    values (uid, k, left(e ->> 't', 60), left(e ->> 'd', 80), r, greatest(1, least(coalesce((e ->> 'n')::int, 1), 200)), t);
    c := c + 1;
  end loop;
  update public.trustleaf_users set last_seen_at = now() where id = uid;
  return jsonb_build_object('stored', c);
end $$;

-- totals: p_uid null = everybody, otherwise one user. p_recent > 0 adds the latest events.
create or replace function public.trustleaf_build_stats(p_uid uuid, p_recent int default 0) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare r jsonb;
begin
  select jsonb_build_object(
    'since',    min(created_at),
    'checked',  count(*) filter (where kind = 'check'),
    'valid',    count(*) filter (where kind = 'check' and result = 'valid'),
    'invalid',  count(*) filter (where kind = 'check' and result = 'invalid'),
    'unsigned', count(*) filter (where kind = 'check' and result = 'unsigned'),
    'error',    count(*) filter (where kind = 'check' and result = 'error'),
    'copies',   coalesce(sum(n) filter (where kind = 'copy'), 0),
    'tools',    count(*) filter (where kind = 'tool'),
    'users',    count(distinct user_id))
  into r from public.trustleaf_events where p_uid is null or user_id = p_uid;

  r := r || jsonb_build_object(
    'types', coalesce((select jsonb_object_agg(doc_type, jsonb_build_object('n', c, 'ok', ok)) from (
        select doc_type, count(*) c, count(*) filter (where result = 'valid') ok
        from public.trustleaf_events
        where kind = 'check' and coalesce(doc_type, '') <> '' and (p_uid is null or user_id = p_uid)
        group by doc_type) t), '{}'::jsonb),
    'menus', coalesce((select jsonb_object_agg(m, c) from (
        select tool m, count(*) c from public.trustleaf_events
        where kind = 'tool' and coalesce(tool, '') <> '' and (p_uid is null or user_id = p_uid) group by tool
        union all
        select 'verify', count(*) from public.trustleaf_events
        where kind = 'check' and (p_uid is null or user_id = p_uid) having count(*) > 0) t), '{}'::jsonb));

  if p_recent > 0 then
    r := r || jsonb_build_object('recent', coalesce((select jsonb_agg(jsonb_build_object(
        'kind', kind, 'tool', tool, 'doc_type', doc_type, 'result', result, 'n', n, 'at', created_at) order by created_at desc, id desc)
      from (select * from public.trustleaf_events where user_id = p_uid order by created_at desc, id desc limit p_recent) x), '[]'::jsonb));
  end if;
  return r;
end $$;
revoke execute on function public.trustleaf_build_stats(uuid, int) from public, anon, authenticated;

create or replace function public.trustleaf_stats_overall(p_token text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
begin
  if public.trustleaf_uid(p_token) is null then raise exception 'invalid_session'; end if;
  return public.trustleaf_build_stats(null, 0);
end $$;

create or replace function public.trustleaf_my_stats(p_token text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare uid uuid := public.trustleaf_uid(p_token);
begin
  if uid is null then raise exception 'invalid_session'; end if;
  return public.trustleaf_build_stats(uid, 30);
end $$;

create or replace function public.trustleaf_admin_user_stats(p_token text, p_user uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public.trustleaf_admin_uid(p_token);
  return public.trustleaf_build_stats(p_user, 60);
end $$;

create or replace function public.trustleaf_admin_clear_user_events(p_token text, p_user uuid) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public.trustleaf_admin_uid(p_token);
  delete from public.trustleaf_events where user_id = p_user;
end $$;

revoke execute on function
  public.trustleaf_log_events(text, jsonb), public.trustleaf_stats_overall(text), public.trustleaf_my_stats(text),
  public.trustleaf_admin_user_stats(text, uuid), public.trustleaf_admin_clear_user_events(text, uuid) from public;
grant execute on function
  public.trustleaf_log_events(text, jsonb), public.trustleaf_stats_overall(text), public.trustleaf_my_stats(text),
  public.trustleaf_admin_user_stats(text, uuid), public.trustleaf_admin_clear_user_events(text, uuid) to anon, authenticated;

notify pgrst, 'reload schema';
