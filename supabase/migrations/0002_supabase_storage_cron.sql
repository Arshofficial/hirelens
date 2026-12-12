-- Supabase-only pieces. Each block is skipped (with a NOTICE) when the schema or extension is
-- absent or not owned by the migrating role, so the same migrations also run on plain Postgres.

-- Private uploads bucket. Only the API (service role) reads/writes it; browsers never touch
-- Storage directly, so no storage.objects policies are needed. The API also creates the bucket
-- on startup if this insert was not permitted.
do $$
begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('uploads', 'uploads', false, 5242880,
            array['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'])
    on conflict (id) do nothing;
  end if;
exception when others then
  raise notice 'uploads bucket not created by migration (%); the API will create it', sqlerrm;
end $$;

-- Housekeeping with pg_cron (Supabase → Database → Extensions → enable pg_cron first).
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('hirelens-cache-cleanup', '17 3 * * *',
      $c$delete from public.llm_cache where expires_at < now()$c$);
    perform cron.schedule('hirelens-ratelimit-cleanup', '*/30 * * * *',
      $c$delete from public.rate_limits where window_start < now() - interval '1 hour'$c$);
    perform cron.schedule('hirelens-requeue-stale', '*/5 * * * *',
      $c$update public.jobs set status = 'queued', locked_at = null, locked_by = null, updated_at = now()
         where status = 'running' and locked_at < now() - interval '5 minutes'$c$);
  end if;
exception when others then
  raise notice 'pg_cron setup skipped: %', sqlerrm;
end $$;
