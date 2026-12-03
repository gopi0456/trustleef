-- TrustLeaf setup, part 1 of 3: tables, admin user, settings
-- Run parts 1, 2, 3 in this order (or run trustleaf_setup.sql once, which has all three).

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

