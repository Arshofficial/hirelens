-- 'failed' = the person tried to apply but couldn't (the form broke, the job closed, the site blocked it).
alter table public.applications drop constraint if exists applications_status_check;
alter table public.applications add constraint applications_status_check
  check (status in ('preparing', 'analysed', 'applied', 'interviewing', 'offer', 'rejected', 'withdrawn', 'failed'));
