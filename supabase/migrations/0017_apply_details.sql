-- Answers a person gives once and every application form asks for: city, notice period, pay, experience, work rights.
create table if not exists public.apply_details (
  user_id     uuid primary key,
  details     jsonb not null default '{}'::jsonb,
  updated_at  timestamptz not null default now()
);
alter table public.apply_details enable row level security;
drop policy if exists apply_details_owner on public.apply_details;
create policy apply_details_owner on public.apply_details for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.apply_details to authenticated;
