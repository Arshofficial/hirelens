-- No-op on Supabase. On plain Postgres (local dev, CI, PGlite tests) this creates the
-- `authenticated` role and an `auth.uid()` that reads the same JWT claim Supabase uses.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
  if not exists (select 1 from information_schema.schemata where schema_name = 'auth') then
    create schema auth;
  end if;
  if not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'auth' and p.proname = 'uid'
  ) then
    execute $f$
      create function auth.uid() returns uuid language sql stable as
      'select nullif(current_setting(''request.jwt.claims'', true)::json->>''sub'', '''')::uuid'
    $f$;
  end if;
end $$;
grant usage on schema auth to authenticated;
