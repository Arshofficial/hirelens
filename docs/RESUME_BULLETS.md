# Resume bullets — Hirelens AI

**Rule: measured numbers only.** Fill each `⟨…⟩` from the live metrics page (`/admin/`, last 14 or 30 days, global scope) or from the latest eval run (CI summary or `eval_runs`). Don't round up. If a number isn't available yet, leave the bullet out.

| Placeholder | Where to read it |
|---|---|
| ⟨p50⟩ / ⟨p95⟩ | Metrics → Latency p50 / p95 (generation calls, cache misses) |
| ⟨cache%⟩ | Metrics → Cache hit rate |
| ⟨cost/analysis⟩ | Metrics → Cost per analysis (estimated at paid-tier list prices) |
| ⟨agreement%⟩ / ⟨citation%⟩ / ⟨halluc%⟩ | Eval runs table, latest passing run on `main` |
| ⟨n⟩ | Eval runs → cases (20) |

## Draft bullets

1. Built and shipped **Hirelens AI**, a production RAG job-match app: Next.js 15, Node/Hono, Supabase Postgres + pgvector, Gemini. Structured JSON output with Zod validation; **⟨citation%⟩ of evidence citations verified** against source chunks at **⟨p95⟩ p95 latency**.
2. Designed a Redis-free Postgres job queue (`FOR UPDATE SKIP LOCKED`, exponential backoff, dead-letter, idempotency keys) and an LLM response cache with a **⟨cache%⟩ hit rate**, at **⟨cost/analysis⟩ estimated cost per analysis**, deployed on a $0 free-tier stack.
3. Added CI evals on **⟨n⟩ hand-labelled resume/JD pairs** that fail the build on quality regressions (**⟨agreement%⟩ score agreement, ⟨halluc%⟩ hallucinated-bullet rate**), plus prompt-injection tests, row-level security and per-user token budgets.

_Status: not filled — no live metrics yet._
