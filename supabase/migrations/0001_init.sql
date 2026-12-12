-- HireLens core schema. Every table has RLS enabled.
-- The API connects with the service connection string and, for user-scoped
-- queries, switches to the `authenticated` role with JWT claims set, so the
-- policies below are enforced for user traffic (see apps/api/src/db/index.ts).

create extension if not exists vector;

-- ---------- documents & chunks ----------
create table if not exists public.documents (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null,
  kind          text not null check (kind in ('resume', 'jd')),
  title         text not null check (char_length(title) between 1 and 200),
  source        text not null check (source in ('upload', 'paste', 'url')),
  storage_path  text,
  source_url    text,
  mime_type     text,
  raw_text      text,
  content_hash  text not null,
  status        text not null default 'pending' check (status in ('pending', 'ready', 'failed')),
  error         text,
  injection_flags int not null default 0,
  is_demo       boolean not null default false,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists documents_user_idx on public.documents (user_id, created_at desc);

create table if not exists public.chunks (
  id           uuid primary key default gen_random_uuid(),
  document_id  uuid not null references public.documents (id) on delete cascade,
  user_id      uuid not null,
  ord          int not null,
  content      text not null,
  token_count  int not null default 0,
  embedding    vector(768),
  created_at   timestamptz not null default now(),
  unique (document_id, ord)
);
create index if not exists chunks_user_doc_idx on public.chunks (user_id, document_id);
create index if not exists chunks_embedding_hnsw on public.chunks using hnsw (embedding vector_cosine_ops);

-- ---------- queue ----------
create table if not exists public.jobs (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null,
  type             text not null check (type in ('ingest', 'match')),
  payload          jsonb not null default '{}'::jsonb,
  status           text not null default 'queued' check (status in ('queued', 'running', 'succeeded', 'failed', 'dead')),
  attempts         int not null default 0,
  max_attempts     int not null default 5,
  run_at           timestamptz not null default now(),
  locked_at        timestamptz,
  locked_by        text,
  last_error       text,
  result           jsonb,
  idempotency_key  text not null unique,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists jobs_claim_idx on public.jobs (status, run_at) where status = 'queued';
create index if not exists jobs_user_idx on public.jobs (user_id, created_at desc);

-- ---------- reports ----------
create table if not exists public.match_reports (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null,
  resume_id       uuid not null references public.documents (id) on delete cascade,
  jd_id           uuid not null references public.documents (id) on delete cascade,
  score           int not null check (score between 0 and 100),
  report          jsonb not null,
  model           text not null,
  prompt_version  text not null,
  citations_total int not null default 0,
  citations_valid int not null default 0,
  created_at      timestamptz not null default now()
);
create index if not exists match_reports_user_idx on public.match_reports (user_id, created_at desc);

create table if not exists public.tailorings (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null,
  report_id   uuid not null references public.match_reports (id) on delete cascade,
  bullets     jsonb not null,
  refused     jsonb not null,
  model       text not null,
  created_at  timestamptz not null default now()
);

create table if not exists public.applications (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null,
  jd_id       uuid references public.documents (id) on delete set null,
  report_id   uuid references public.match_reports (id) on delete set null,
  company     text not null check (char_length(company) between 1 and 120),
  role        text not null check (char_length(role) between 1 and 120),
  status      text not null default 'analysed'
              check (status in ('analysed', 'applied', 'interviewing', 'offer', 'rejected', 'withdrawn')),
  score       int check (score between 0 and 100),
  notes       text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists applications_user_idx on public.applications (user_id, created_at desc);

create table if not exists public.chat_messages (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null,
  thread_id   uuid not null,
  role        text not null check (role in ('user', 'assistant')),
  content     text not null,
  citations   jsonb not null default '[]'::jsonb,
  created_at  timestamptz not null default now()
);
create index if not exists chat_thread_idx on public.chat_messages (user_id, thread_id, created_at);

-- ---------- LLM ops ----------
create table if not exists public.llm_calls (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid,
  purpose        text not null,
  provider       text not null,
  model          text not null,
  input_tokens   int not null default 0,
  output_tokens  int not null default 0,
  cost_usd       numeric(12, 8) not null default 0,
  latency_ms     int not null default 0,
  cache_hit      boolean not null default false,
  ok             boolean not null default true,
  error          text,
  request_id     text,
  created_at     timestamptz not null default now()
);
create index if not exists llm_calls_created_idx on public.llm_calls (created_at desc);
create index if not exists llm_calls_user_idx on public.llm_calls (user_id, created_at desc);

create table if not exists public.llm_cache (
  key         text primary key,
  model       text not null,
  response    jsonb not null,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null
);
create index if not exists llm_cache_expiry_idx on public.llm_cache (expires_at);

create table if not exists public.rate_limits (
  subject       text not null,
  bucket        text not null,
  window_start  timestamptz not null,
  count         int not null default 0,
  primary key (subject, bucket, window_start)
);

create table if not exists public.token_usage_daily (
  subject  text not null,
  day      date not null,
  tokens   int not null default 0,
  primary key (subject, day)
);

create table if not exists public.eval_runs (
  id                        uuid primary key default gen_random_uuid(),
  git_sha                   text,
  provider                  text not null,
  model                     text not null,
  n_cases                   int not null,
  score_agreement           numeric(5, 4),
  score_mae                 numeric(6, 2),
  citation_validity         numeric(5, 4),
  hallucinated_bullet_rate  numeric(5, 4),
  injection_passed          boolean,
  passed                    boolean not null,
  details                   jsonb not null default '{}'::jsonb,
  created_at                timestamptz not null default now()
);

-- ---------- RLS ----------
alter table public.documents          enable row level security;
alter table public.chunks             enable row level security;
alter table public.jobs               enable row level security;
alter table public.match_reports      enable row level security;
alter table public.tailorings         enable row level security;
alter table public.applications       enable row level security;
alter table public.chat_messages      enable row level security;
alter table public.llm_calls          enable row level security;
alter table public.llm_cache          enable row level security;
alter table public.rate_limits        enable row level security;
alter table public.token_usage_daily  enable row level security;
alter table public.eval_runs          enable row level security;

-- Owner policies: users see and change only their own rows.
do $$
declare t text;
begin
  foreach t in array array['documents','chunks','jobs','match_reports','tailorings','applications','chat_messages']
  loop
    execute format('drop policy if exists %I on public.%I', t || '_owner_all', t);
    execute format(
      'create policy %I on public.%I for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid())',
      t || '_owner_all', t);
  end loop;
end $$;

drop policy if exists llm_calls_owner_select on public.llm_calls;
create policy llm_calls_owner_select on public.llm_calls for select to authenticated using (user_id = auth.uid());
drop policy if exists llm_calls_owner_insert on public.llm_calls;
create policy llm_calls_owner_insert on public.llm_calls for insert to authenticated with check (user_id = auth.uid());

drop policy if exists eval_runs_read on public.eval_runs;
create policy eval_runs_read on public.eval_runs for select to authenticated using (true);

-- llm_cache, rate_limits, token_usage_daily: no policies → only the service role touches them.

grant usage on schema public to authenticated;
grant select, insert, update, delete on
  public.documents, public.chunks, public.jobs, public.match_reports, public.tailorings,
  public.applications, public.chat_messages
  to authenticated;
grant select, insert on public.llm_calls to authenticated;
grant select on public.eval_runs to authenticated;
