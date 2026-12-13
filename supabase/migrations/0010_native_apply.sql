-- Native Apply with AI: HireLens writes the application kit (tailored resume, cover note, answers) itself.
-- Queued applications are handed to the user's own Claude through the HireLens connector (MCP).
alter table public.applications add column if not exists kit jsonb;
alter table public.applications add column if not exists kit_model text;
alter table public.applications add column if not exists queued_at timestamptz;

-- One personal connector key per user. Only a hash is stored; the full link is shown once.
create table if not exists public.connector_keys (
  user_id       uuid primary key,
  token_hash    text not null unique,
  created_at    timestamptz not null default now(),
  last_used_at  timestamptz
);
alter table public.connector_keys enable row level security;
drop policy if exists connector_keys_owner_select on public.connector_keys;
create policy connector_keys_owner_select on public.connector_keys for select to authenticated using (user_id = auth.uid());
