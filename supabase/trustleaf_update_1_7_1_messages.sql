-- TrustLeaf update 1.7.1: messages between users and the admin.
-- Run this ONCE in Supabase > SQL Editor (safe to run again).

create table if not exists public.trustleaf_messages (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references public.trustleaf_users(id) on delete cascade,
  sender     text not null check (sender in ('user','admin')),
  body       text not null,
  created_at timestamptz not null default now(),
  read_at    timestamptz
);
create index if not exists trustleaf_messages_user_idx on public.trustleaf_messages(user_id, created_at);
alter table public.trustleaf_messages enable row level security;
revoke all on public.trustleaf_messages from anon, authenticated;

-- a user sends a message to the admin (works even after access has ended)
create or replace function public.trustleaf_send_message(p_token text, p_body text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare uid uuid := public.trustleaf_uid(p_token); b text := left(trim(coalesce(p_body,'')), 1000);
begin
  if uid is null then raise exception 'invalid_session'; end if;
  if length(b) < 1 then raise exception 'empty_message'; end if;
  if (select count(*) from public.trustleaf_messages
       where user_id = uid and sender = 'user' and created_at > now() - interval '1 day') >= 20
  then raise exception 'too_many_messages'; end if;
  insert into public.trustleaf_messages(user_id, sender, body) values (uid, 'user', b);
  return jsonb_build_object('ok', true);
end $$;

-- the user's own conversation (admin replies get marked as read)
create or replace function public.trustleaf_my_messages(p_token text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare uid uuid := public.trustleaf_uid(p_token); r jsonb;
begin
  if uid is null then raise exception 'invalid_session'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'sender', sender, 'body', body, 'created_at', created_at)
         order by created_at, id), '[]'::jsonb) into r
  from (select * from public.trustleaf_messages where user_id = uid order by created_at desc, id desc limit 50) m;
  update public.trustleaf_messages set read_at = now() where user_id = uid and sender = 'admin' and read_at is null;
  return r;
end $$;

-- how many admin replies has this user not opened yet
create or replace function public.trustleaf_my_unread(p_token text) returns int
language plpgsql security definer set search_path = public, extensions as $$
declare uid uuid := public.trustleaf_uid(p_token);
begin
  if uid is null then return 0; end if;
  return (select count(*) from public.trustleaf_messages where user_id = uid and sender = 'admin' and read_at is null);
end $$;

-- admin: one row per user who has written, newest first
create or replace function public.trustleaf_admin_inbox(p_token text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public.trustleaf_admin_uid(p_token);
  return coalesce((
    select jsonb_agg(x order by (x->>'last_at') desc) from (
      select jsonb_build_object('user_id', u.id, 'username', u.username, 'full_name', u.full_name,
        'last_body', (select body from public.trustleaf_messages m2 where m2.user_id = u.id order by m2.created_at desc, m2.id desc limit 1),
        'last_sender', (select sender from public.trustleaf_messages m2 where m2.user_id = u.id order by m2.created_at desc, m2.id desc limit 1),
        'last_at', max(m.created_at),
        'unread', count(*) filter (where m.sender = 'user' and m.read_at is null)) as x
      from public.trustleaf_messages m join public.trustleaf_users u on u.id = m.user_id
      group by u.id) t), '[]'::jsonb);
end $$;

-- admin: open a conversation (marks the user's messages as read)
create or replace function public.trustleaf_admin_thread(p_token text, p_user uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare r jsonb;
begin
  perform public.trustleaf_admin_uid(p_token);
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'sender', sender, 'body', body, 'created_at', created_at)
         order by created_at, id), '[]'::jsonb) into r
  from (select * from public.trustleaf_messages where user_id = p_user order by created_at desc, id desc limit 100) m;
  update public.trustleaf_messages set read_at = now() where user_id = p_user and sender = 'user' and read_at is null;
  return r;
end $$;

create or replace function public.trustleaf_admin_reply(p_token text, p_user uuid, p_body text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare b text := left(trim(coalesce(p_body,'')), 1000);
begin
  perform public.trustleaf_admin_uid(p_token);
  if length(b) < 1 then raise exception 'empty_message'; end if;
  insert into public.trustleaf_messages(user_id, sender, body, read_at) values (p_user, 'admin', b, null);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.trustleaf_admin_clear_thread(p_token text, p_user uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public.trustleaf_admin_uid(p_token);
  delete from public.trustleaf_messages where user_id = p_user;
  return jsonb_build_object('ok', true);
end $$;

revoke execute on function
  public.trustleaf_send_message(text, text), public.trustleaf_my_messages(text), public.trustleaf_my_unread(text),
  public.trustleaf_admin_inbox(text), public.trustleaf_admin_thread(text, uuid),
  public.trustleaf_admin_reply(text, uuid, text), public.trustleaf_admin_clear_thread(text, uuid) from public;
grant execute on function
  public.trustleaf_send_message(text, text), public.trustleaf_my_messages(text), public.trustleaf_my_unread(text),
  public.trustleaf_admin_inbox(text), public.trustleaf_admin_thread(text, uuid),
  public.trustleaf_admin_reply(text, uuid, text), public.trustleaf_admin_clear_thread(text, uuid) to anon, authenticated;

notify pgrst, 'reload schema';
