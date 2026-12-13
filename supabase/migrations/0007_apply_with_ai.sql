-- Apply with AI: the user runs a HireLens-written prompt in their own Claude / ChatGPT, which tailors the
-- resume to one job and returns a one-time code. Pasting the code back links the application to the tracker.

-- Tailored resumes (pasted back from the user's AI, for re-scoring) are documents of their own source,
-- kept out of resume pickers and "latest resume" lookups.
alter table public.documents drop constraint if exists documents_source_check;
alter table public.documents add constraint documents_source_check check (source in ('upload', 'paste', 'url', 'posting', 'tailored'));

-- 'preparing' = prompt handed out, code not pasted back yet (hidden from the tracker).
alter table public.applications drop constraint if exists applications_status_check;
alter table public.applications add constraint applications_status_check
  check (status in ('preparing', 'analysed', 'applied', 'interviewing', 'offer', 'rejected', 'withdrawn'));

alter table public.applications add column if not exists posting_id uuid references public.postings (id) on delete set null;
alter table public.applications add column if not exists resume_id uuid references public.documents (id) on delete set null;
alter table public.applications add column if not exists via text not null default 'manual';
alter table public.applications add column if not exists ai_provider text;
alter table public.applications add column if not exists ai_device text;
alter table public.applications add column if not exists ai_code text;
alter table public.applications add column if not exists ai_estimate int;
alter table public.applications add column if not exists share_token text;
alter table public.applications add column if not exists share_expires_at timestamptz;
alter table public.applications add column if not exists tailored_doc_id uuid references public.documents (id) on delete set null;
alter table public.applications add column if not exists tailored_report_id uuid references public.match_reports (id) on delete set null;
alter table public.applications add column if not exists tailored_score int;
alter table public.applications add column if not exists applied_at timestamptz;

alter table public.applications drop constraint if exists applications_via_check;
alter table public.applications add constraint applications_via_check check (via in ('manual', 'ai'));
alter table public.applications drop constraint if exists applications_ai_provider_check;
alter table public.applications add constraint applications_ai_provider_check check (ai_provider is null or ai_provider in ('anthropic', 'openai'));
alter table public.applications drop constraint if exists applications_ai_device_check;
alter table public.applications add constraint applications_ai_device_check check (ai_device is null or ai_device in ('computer', 'phone'));
alter table public.applications drop constraint if exists applications_ai_estimate_check;
alter table public.applications add constraint applications_ai_estimate_check check (ai_estimate is null or ai_estimate between 0 and 100);
alter table public.applications drop constraint if exists applications_tailored_score_check;
alter table public.applications add constraint applications_tailored_score_check check (tailored_score is null or tailored_score between 0 and 100);

create unique index if not exists applications_ai_code_idx on public.applications (ai_code) where ai_code is not null;
create unique index if not exists applications_share_token_idx on public.applications (share_token) where share_token is not null;
create index if not exists applications_posting_idx on public.applications (user_id, posting_id);
