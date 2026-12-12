-- Chat history belongs to the account (not the browser): one row per conversation.
create table if not exists public.chats (
  id          uuid primary key,
  user_id     uuid not null,
  title       text not null default 'New chat',
  messages    jsonb not null default '[]'::jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists chats_user_idx on public.chats (user_id, updated_at desc);

alter table public.chats enable row level security;
drop policy if exists chats_owner_all on public.chats;
create policy chats_owner_all on public.chats for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.chats to authenticated;
