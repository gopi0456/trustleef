-- TrustLeaf update 1.9.0: root certificates shared with every phone.
-- The admin imports or downloads a root once and every signed-in phone picks it up by itself.
-- Run ONCE in Supabase > SQL Editor (safe to repeat). Certificates are public data.

create table if not exists public.trustleaf_roots (
  fp         text primary key,                                  -- SHA-256 of the certificate
  name       text not null,
  b64        text not null check (length(b64) between 100 and 30000),
  added_by   uuid references public.trustleaf_users(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.trustleaf_roots enable row level security;
revoke all on public.trustleaf_roots from anon, authenticated;

-- any signed-in phone reads the shared roots
create or replace function public.trustleaf_roots_list(p_token text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
begin
  if public.trustleaf_uid(p_token) is null then raise exception 'invalid_session'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('fp', fp, 'name', name, 'b64', b64) order by created_at, fp)
                   from public.trustleaf_roots), '[]'::jsonb);
end $$;

-- admin shares / un-shares a root
create or replace function public.trustleaf_admin_root_add(p_token text, p_fp text, p_name text, p_b64 text) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare a uuid := public.trustleaf_admin_uid(p_token);
begin
  if p_fp !~ '^[0-9a-fA-F]{64}$' then raise exception 'bad_certificate'; end if;
  insert into public.trustleaf_roots(fp, name, b64, added_by) values (lower(p_fp), left(coalesce(p_name, 'Root'), 120), p_b64, a)
  on conflict (fp) do update set name = excluded.name, b64 = excluded.b64;
end $$;

create or replace function public.trustleaf_admin_root_remove(p_token text, p_fp text) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public.trustleaf_admin_uid(p_token);
  delete from public.trustleaf_roots where fp = lower(p_fp);
end $$;

revoke execute on function public.trustleaf_roots_list(text), public.trustleaf_admin_root_add(text, text, text, text),
  public.trustleaf_admin_root_remove(text, text) from public;
grant execute on function public.trustleaf_roots_list(text), public.trustleaf_admin_root_add(text, text, text, text),
  public.trustleaf_admin_root_remove(text, text) to anon, authenticated;

notify pgrst, 'reload schema';
