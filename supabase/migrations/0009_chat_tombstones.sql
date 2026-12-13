-- Deleted chats are remembered (id only), so a device that still has an old copy can't upload it again,
-- and other devices learn to drop it from their cache.
create table if not exists public.chat_tombstones (
  id          uuid not null,
  user_id     uuid not null,
  deleted_at  timestamptz not null default now(),
  primary key (user_id, id)
);
create index if not exists chat_tombstones_user_idx on public.chat_tombstones (user_id, deleted_at desc);
alter table public.chat_tombstones enable row level security;
drop policy if exists chat_tombstones_owner_select on public.chat_tombstones;
create policy chat_tombstones_owner_select on public.chat_tombstones for select to authenticated using (user_id = auth.uid());
