-- How an uploaded resume looks (fonts, sizes, headings, bullets, dates), so the tailored resume can match it.
alter table public.documents add column if not exists style jsonb;
