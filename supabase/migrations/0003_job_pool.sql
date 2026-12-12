-- Job pool: public vacancies pulled from job APIs every ~2 minutes (new batch first,
-- otherwise backfill of older postings). Postings are shared, read-only reference data.

-- array_to_string is only STABLE; generated columns need IMMUTABLE.
create or replace function public.hl_tags_text(text[]) returns text
  language sql immutable parallel safe as $$ select coalesce(array_to_string($1, ' '), '') $$;

create table if not exists public.postings (
  id            uuid primary key default gen_random_uuid(),
  job_code      text not null unique,                 -- short public Job ID, e.g. HL-7K2QX9
  source        text not null,                        -- arbeitnow | remotive | greenhouse:<board> | lever:<co> | ashby:<org> | adzuna:<cc> | sample
  external_id   text not null,
  title         text not null,
  company       text not null,
  location      text not null default '',
  remote        boolean not null default false,
  country       text,
  url           text not null,
  description   text not null default '',
  tags          text[] not null default '{}',
  posted_at     timestamptz,
  fetched_at    timestamptz not null default now(),
  embedding     vector(768),
  search        tsvector generated always as (
                  setweight(to_tsvector('english', coalesce(title, '')), 'A') ||
                  setweight(to_tsvector('english', coalesce(company, '') || ' ' || public.hl_tags_text(tags)), 'B') ||
                  setweight(to_tsvector('english', coalesce(location, '')), 'B') ||
                  setweight(to_tsvector('english', left(coalesce(description, ''), 20000)), 'C')
                ) stored,
  unique (source, external_id)
);
create index if not exists postings_search_idx on public.postings using gin (search);
create index if not exists postings_posted_idx on public.postings (posted_at desc nulls last);
create index if not exists postings_embedding_hnsw on public.postings using hnsw (embedding vector_cosine_ops);
create index if not exists postings_unembedded_idx on public.postings (fetched_at) where embedding is null;

-- Per-source cursor: when it last ran, and how far back the backfill has reached.
create table if not exists public.source_cursors (
  source          text primary key,
  last_run_at     timestamptz,
  last_new_at     timestamptz,
  backfill_page   int not null default 1,
  backfill_done   boolean not null default false,
  last_error      text,
  updated_at      timestamptz not null default now()
);

-- One row per refresh tick, for the metrics page.
create table if not exists public.ingest_runs (
  id          uuid primary key default gen_random_uuid(),
  source      text not null,
  mode        text not null check (mode in ('new', 'backfill', 'skip')),
  page        int,
  fetched     int not null default 0,
  inserted    int not null default 0,
  embedded    int not null default 0,
  ok          boolean not null default true,
  error       text,
  ms          int not null default 0,
  created_at  timestamptz not null default now()
);
create index if not exists ingest_runs_created_idx on public.ingest_runs (created_at desc);

-- Documents can now be created from a pooled posting.
alter table public.documents drop constraint if exists documents_source_check;
alter table public.documents add constraint documents_source_check check (source in ('upload', 'paste', 'url', 'posting'));
alter table public.documents add column if not exists posting_id uuid references public.postings (id) on delete set null;

alter table public.postings       enable row level security;
alter table public.source_cursors enable row level security;
alter table public.ingest_runs    enable row level security;

drop policy if exists postings_read on public.postings;
create policy postings_read on public.postings for select to authenticated using (true);
grant select on public.postings to authenticated;
-- source_cursors, ingest_runs: service role only.
