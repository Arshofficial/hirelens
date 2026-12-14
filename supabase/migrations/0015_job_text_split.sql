-- Full descriptions move to file storage (gzip); the row keeps a summary, its skills and the search index.
alter table public.postings add column if not exists skills text[] not null default '{}';
alter table public.postings add column if not exists body_key text;   -- file with the full text, null = description is complete
alter table public.postings add column if not exists body_hash text;  -- fingerprint of the full text, to spot real changes

-- Search now also covers the skills found in the full text, so moving the text out loses no matches on skills.
drop index if exists public.postings_search_idx;
alter table public.postings drop column if exists search;
alter table public.postings add column search tsvector generated always as (
  setweight(to_tsvector('english', coalesce(title, '')), 'A') ||
  setweight(to_tsvector('english', coalesce(company, '') || ' ' || public.hl_tags_text(tags) || ' ' || public.hl_tags_text(skills)), 'B') ||
  setweight(to_tsvector('english', coalesce(location, '')), 'B') ||
  setweight(to_tsvector('english', left(coalesce(description, ''), 4000)), 'C')
) stored;
create index if not exists postings_search_idx on public.postings using gin (search);
