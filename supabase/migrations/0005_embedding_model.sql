-- Track which embedding model produced each vector, so switching models (e.g. mock → Gemini)
-- re-embeds automatically instead of comparing incompatible vectors.
alter table public.chunks   add column if not exists embedding_model text;
alter table public.postings add column if not exists embedding_model text;
