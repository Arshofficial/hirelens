-- Fit many more postings on the free 2 GB disk without dropping any detail.
-- 1) Posting vectors as half-precision (halfvec): half the space, same ranking quality for cosine search.
drop index if exists public.postings_embedding_hnsw;
alter table public.postings alter column embedding type halfvec(768) using embedding::halfvec(768);
create index if not exists postings_embedding_hnsw on public.postings using hnsw (embedding halfvec_cosine_ops);

-- 2) Faster, tighter compression for long descriptions (Supabase Postgres has lz4; plain builds keep pglz).
do $$
begin
  alter table public.postings alter column description set compression lz4;
exception when others then
  raise notice 'lz4 compression not available: %', sqlerrm;
end $$;

-- 3) Vacuum the busiest table early, so space from removed postings is reused instead of growing the disk.
alter table public.postings set (autovacuum_vacuum_scale_factor = 0.05, autovacuum_analyze_scale_factor = 0.05);
