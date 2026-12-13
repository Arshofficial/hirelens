-- One connector link per AI app (Claude, ChatGPT), so each can be replaced or disconnected on its own.
alter table public.connector_keys add column if not exists client text not null default 'claude';
alter table public.connector_keys drop constraint if exists connector_keys_pkey;
alter table public.connector_keys add constraint connector_keys_pkey primary key (user_id, client);
