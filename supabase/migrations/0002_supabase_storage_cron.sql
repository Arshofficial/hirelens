-- Supabase-only pieces. Each block is skipped when the schema/extension is absent,
-- so the same migration set also runs on plain Postgres (local dev, tests).

-- Private uploads bucket, files stored under <user_id>/<document_id>/<file>.
do $$
begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('uploads', 'uploads', false, 5242880,
            array['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'])
    on conflict (id) do nothing;

    execute 'drop policy if exists uploads_owner_read on storage.objects';
    execute $p$create policy uploads_owner_read on storage.objects for select to authenticated
      using (bucket_id = 'uploads' and (storage.foldername(name))[1] = auth.uid()::text)$p$;
  end if;
end $$;

-- Housekeeping with pg_cron (enable "pg_cron" in Supabase → Database → Extensions first).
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
