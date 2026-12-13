-- Vic: HireLens's WhatsApp assistant. People message Vic first (link or QR shared by us); Vic only replies.
create table if not exists public.vic_contacts (
  wa_id        text primary key,               -- the person's WhatsApp id (their number), needed to reply
  history      jsonb not null default '[]',    -- last few turns, for context; trimmed to 10
  seen_ids     jsonb not null default '[]',    -- recent message ids, so a webhook retry doesn't double-reply
  opted_out    boolean not null default false, -- sent STOP: Vic stays silent until they send START
  day          date not null default current_date,
  msgs_today   int not null default 0,
  created_at   timestamptz not null default now(),
  last_at      timestamptz not null default now()
);
alter table public.vic_contacts enable row level security; -- server only, no user policies

-- Where an account came from (e.g. 'vic'), set once at sign-up. Counts Vic's signups toward its cap.
create table if not exists public.signup_sources (
  user_id    uuid primary key,
  source     text not null check (source ~ '^[a-z0-9-]{2,24}$'),
  created_at timestamptz not null default now()
);
create index if not exists signup_sources_source_idx on public.signup_sources (source);
alter table public.signup_sources enable row level security;
drop policy if exists signup_sources_owner_select on public.signup_sources;
create policy signup_sources_owner_select on public.signup_sources for select to authenticated using (user_id = auth.uid());
