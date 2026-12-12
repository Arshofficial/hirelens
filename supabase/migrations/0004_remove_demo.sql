-- The public demo was removed: everyone uses their own account. Delete the seeded demo rows.
delete from public.applications  where user_id = '00000000-0000-4000-8000-00000000d3e0';
delete from public.tailorings    where user_id = '00000000-0000-4000-8000-00000000d3e0';
delete from public.chat_messages where user_id = '00000000-0000-4000-8000-00000000d3e0';
delete from public.match_reports where user_id = '00000000-0000-4000-8000-00000000d3e0';
delete from public.jobs          where user_id = '00000000-0000-4000-8000-00000000d3e0';
delete from public.documents     where user_id = '00000000-0000-4000-8000-00000000d3e0';
delete from public.llm_calls     where user_id = '00000000-0000-4000-8000-00000000d3e0';
