-- Apply with AI is prepared in steps (tailored resume, then cover note + answers). Each finished step is saved
-- here, so a failure or lost connection resumes from the step that didn't finish instead of starting over.
alter table public.applications add column if not exists kit_parts jsonb not null default '{}';
