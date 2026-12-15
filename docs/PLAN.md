# Hirelens AI — one-page plan

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    W[Next.js 15 static site<br/>Render static, free]
  end
  subgraph Render free web service
    A[Hono API<br/>Zod, rate limits, budgets]
    Q[In-process worker<br/>SKIP LOCKED poller]
  end
  subgraph Supabase free
    AU[Auth<br/>Google + magic link]
    PG[(Postgres + pgvector<br/>RLS on every table)]
    ST[Storage<br/>uploads bucket]
    CR[pg_cron<br/>cache + window cleanup]
  end
  G[LLM provider adapter<br/>Gemini / Groq / OpenAI / mock]

  W -- JWT --> A
  W -- sign in --> AU
  A -- verify JWT via JWKS --> AU
  A -- jobs table --> PG
  Q -- claim / retry / dead-letter --> PG
  Q -- download --> ST
  A -- upload --> ST
  A & Q -- cache, cost log --> PG
  A & Q --> G
  CR --> PG
```

## DB schema (all tables: RLS on, `user_id = auth.uid()` policies)

| Table | Purpose |
|---|---|
| `documents` | resume / JD, source, status, extracted text, content hash |
| `chunks` | ordered chunk text + `vector(768)` embedding (HNSW cosine) |
| `jobs` | queue: type, payload, status, attempts, `run_at`, `idempotency_key` unique, `dead` status |
| `match_reports` | score, structured report JSON, model, prompt version |
| `tailorings` | grounded bullets + refused bullets per report |
| `applications` | tracker rows: company, role, status, score, date |
| `chat_messages` | streamed chat history + citations |
| `llm_calls` | every LLM call: tokens, est. cost, latency, cache hit, ok/error, request id |
| `llm_cache` | hash(model+prompt version+prompt+inputs) → response, `expires_at` |
| `rate_limits` | per-user per-bucket per-minute counters |
| `token_usage_daily` | per-user daily token budget |
| `eval_runs` | eval metrics per CI run, for the metrics page |

## API routes (`/v1`, Zod-validated, one error shape)

| Method | Route | Notes |
|---|---|---|
| GET | `/health`, `/health/ready` | warm-up ping, DB check |
| GET | `/v1/me` | budget + usage |
| POST | `/v1/documents` | multipart resume (PDF/DOCX) or JSON JD (text/url) → ingest job |
| GET/DELETE | `/v1/documents[/:id]` | list / delete |
| GET | `/v1/jobs/:id` | job status polling |
| POST | `/v1/matches` | `{resumeId, jdId}` → match job |
| GET | `/v1/matches[/:id]` | reports |
| POST | `/v1/matches/:id/tailor` | grounded bullets, refusals |
| POST | `/v1/chat` | SSE stream, inline `[S1]` citations |
| GET/POST/PATCH | `/v1/applications[/:id]` | tracker |
| GET | `/v1/metrics` | tokens, cost, p50/p95, cache hit, failed jobs, evals |

Demo mode: header `x-hirelens-demo: 1`, no sign-in, read-only on seeded **Test** data.

## Job flow

```mermaid
sequenceDiagram
  participant U as User
  participant A as API
  participant J as jobs table
  participant W as Worker
  participant L as LLM
  U->>A: POST /v1/documents
  A->>J: insert (idempotency_key = user+sha256(content))
  A-->>U: 202 {documentId, jobId}
  W->>J: UPDATE … WHERE id = (SELECT … FOR UPDATE SKIP LOCKED)
  W->>W: parse → strip injections → chunk
  W->>L: embed chunks (cached)
  W->>J: succeeded | queued w/ backoff | dead
  U->>A: GET /v1/jobs/:id (poll)
```

Retries: `run_at = now() + 2^attempts × 5s (+jitter)`, `max_attempts = 5`, then `dead`.
Stale locks (> 5 min) are re-queued.
