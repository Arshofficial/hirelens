-- Facts found on the person's GitHub or LinkedIn that their resume leaves out. Suggested by Hirelens AI, kept only
-- when the person accepts them; accepted ones are added to what application kits may use.
create table if not exists public.profile_extras (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null,
  source      text not null check (source in ('github', 'linkedin')),
  section     text not null,
  text        text not null check (char_length(text) between 3 and 400),
  ref         text,
  status      text not null default 'suggested' check (status in ('suggested', 'accepted', 'rejected')),
  created_at  timestamptz not null default now()
);
create index if not exists profile_extras_user_idx on public.profile_extras (user_id, source, status);
alter table public.profile_extras enable row level security;
drop policy if exists profile_extras_owner on public.profile_extras;
create policy profile_extras_owner on public.profile_extras for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.profile_extras to authenticated;
