# Hirelens AI

**A job-match copilot that shows its receipts.** One chat window over a live pool of public job postings (refreshed every 2 minutes) — search by keywords or Job ID, attach a resume, and open any job in a modal to score the match. Upload a resume and job descriptions; Hirelens AI scores the fit, cites the exact resume lines behind every claim, suggests resume bullets it can prove from your own words, and lets you chat with your documents — run like a production LLM system: background queue, cache, rate limits, token budgets, cost tracking, evals in CI.

- **Live app:** _add after first deploy_ — `https://hirelens-web.onrender.com`
- **API:** _add after first deploy_ — `https://hirelens-api-oop3.onrender.com/health`
- **Accounts:** email + password sign-up (Supabase Auth), Google optional

> Free hosting: the API sleeps after 15 min idle on Render's free plan. The UI pings `/health` and shows a "waking up" banner; the first request can take ~30–60 s.

## The problem

Candidates and recruiters paste resumes into chatbots and get confident scores with no evidence — and "tailored" bullets that quietly invent tools, numbers and titles. Hirelens AI makes every claim checkable: scores come with verbatim quotes tied to resume chunks, and suggested bullets are refused unless a source chunk supports them.

## Screenshots

| Chat-first home (ambient light, live pool) | Job search + RAG answers in one chat |
|---|---|
| ![Home](docs/screenshots/home.png) | ![Chat](docs/screenshots/chat.png) |
| **Posting modal: Job ID, details, match** | **Match report modal: citations + grounded bullets** |
| ![Posting](docs/screenshots/posting.png) | ![Report](docs/screenshots/report.png) |
| **Job pool browser + refresh status** | **LLM ops metrics** |
| ![Pool](docs/screenshots/pool.png) | ![Metrics](docs/screenshots/metrics.png) |

_Current screenshots come from a local run with the offline `mock` provider and the `sample` job source, so every posting is labelled Test. Replace them with live screenshots after deploy: `node apps/web/e2e/screenshots.mjs`._

## Architecture

```mermaid
flowchart LR
  W[Next.js 15 static site<br/>Render static · free] -- Supabase JWT --> A
  W -- Google / magic link --> AU[Supabase Auth]
  subgraph R[Render web service · free]
    A[Hono API<br/>Zod · rate limits · budgets] --- Q[In-process worker<br/>FOR UPDATE SKIP LOCKED]
  end
  A -- verify via JWKS --> AU
  A & Q --> PG[(Supabase Postgres + pgvector<br/>RLS on every table)]
  A & Q --> ST[Supabase Storage]
  A & Q --> L[Provider adapter<br/>Gemini · OpenAI · Groq · mock]
  CR[pg_cron] --> PG
```

More detail (schema, routes, job flow): [`docs/PLAN.md`](docs/PLAN.md).

| Layer | Choice |
|---|---|
| Web | Next.js 15 App Router, TypeScript strict, Tailwind v4, shadcn/ui, static export |
| API + worker | Node 22, Hono, Zod, pino JSON logs — one free Render service |
| Data | Supabase Postgres + pgvector (HNSW, cosine), Storage, Auth, pg_cron |
| LLM | Gemini `gemini-3.5-flash` (generation; 2.5 models are closed to new API keys), `gemini-embedding-001` @ 768 dims (embeddings) |
| Tests | Vitest (unit + integration on embedded PGlite+pgvector), Playwright smoke, eval harness |

## Job pool

- **Sources: public job APIs only.** No scraping of sites whose terms forbid it. Arbeitnow and Remotive need no key. Adzuna has a free key and is the best India-wide source. Greenhouse, Lever and Ashby boards cover the companies you list. `sample` is offline Test data. Each source is an adapter in `apps/api/src/pool/sources.ts` with its own minimum call interval.
- **Refresh every 2 minutes.** Each tick takes a DB lease, so only one instance ingests at a time, and picks the source that is due and least recently run. It fetches that source's **newest** page. **If nothing new came back, it backfills**: it fetches the next older page of a paginated source and advances a per-source cursor until the source runs out of pages. Every tick is logged in `ingest_runs`.
- **Trigger.** In production, Supabase `pg_cron` and `pg_net` POST `/internal/pool/tick` every 2 minutes with a shared secret, which also keeps the free Render API awake. Locally, an in-process timer runs the same tick.
- **Search.**
  - **Job ID** (`HL-XXXXXXX`, stable per posting): exact lookup.
  - **Keywords:** Postgres full-text search, weighted title > company/tags/location > body, all-terms matches first, decayed by age, with city aliases (Bangalore → Bengaluru).
  - **"Jobs that match my resume":** pgvector cosine search between the resume and posting embeddings. A few postings are embedded per tick to stay within the free quota.
- **Chat router.** A deterministic intent router (`pool/assistant.ts`) decides between job search, Job ID, resume ranking and questions about your documents. Routing is free and instant; the LLM runs only for document Q&A and match reports.
- **Hygiene.** Postings are upserted on `(source, external_id)`. Postings older than 45 days are pruned (no row cap), except postings you've matched against. Vectors are half-precision and descriptions lz4-compressed; fetching pauses (nothing is deleted) if the database nears the free 2 GB disk (POOL_PAUSE_AT_DB_MB).

## LLM in production

**Structured output.** Match and tailoring calls use the provider's JSON-schema mode, then Zod-validate. Invalid output gets one repair retry with the validation errors; a second failure is a retryable job error. (`apps/api/src/llm/service.ts`)

**Provider fallback.** Generation goes through a chain: primary model first (Gemini 3.5 Flash), then backups (Gemini 3.5 Flash-Lite, Groq, OpenRouter, OpenAI, whichever have keys). A bad key, missing model, quota hit or outage moves the call to the next provider. Streams fall back only before the first token. Every attempt is logged with the model that actually served it. Embeddings never fall back, because vectors from different models can't be compared. Local diagnostics: `GET /health/llm`.

**Grounding and citations.** Chunks are labelled `R1…`/`J1…` in the prompt. Every evidence quote is checked to appear *verbatim* (after normalisation) in the cited **resume** chunk; invalid quotes are dropped, and a "met" requirement left without evidence is downgraded to "partial". The report shows `valid/total` citations. (`services/grounding.ts`)

**Grounded tailoring.** A suggested bullet is shown only if it cites a chunk of this resume, its source quote is verbatim, every number in it exists in that chunk, and most of its content words come from the chunk. Everything else is listed as refused, with the reason.

**Queue.** A Postgres `jobs` table — no Redis. Workers claim with `UPDATE … WHERE id = (SELECT … FOR UPDATE SKIP LOCKED LIMIT 1)`. Retryable failures back off exponentially with jitter (`5s × 2^(n-1)`), and after `max_attempts` a job goes to `dead`. Permanent errors (bad input) go to `failed` at once. `idempotency_key` is unique: re-uploads and double-clicks return the existing job. Stale `running` jobs (instance recycled mid-job) are re-queued by the worker and by pg_cron. (`services/queue.ts`, `worker.ts`)

**Cache.** `sha256(provider + model + prompt version + system + prompt)` → `llm_cache` row with a TTL (default 7 days); embeddings are cached per text. Cache hits are logged as zero-cost calls, so the hit rate is measurable.

**Cost and latency.** Every call — success, failure or cache hit — writes a row to `llm_calls`: tokens in/out, estimated USD (paid-tier list prices; on the free tier the real bill is $0), latency, request ID. The metrics page computes p50/p95 with `percentile_cont`, cache hit rate, failed/dead jobs and cost per analysis.

**Rate limits and budgets.** Per-user fixed-window counters in Postgres (`rate_limits`): 120 req/min overall (the UI polls while jobs run), 6/min for LLM routes. A daily token budget per user (`token_usage_daily`) is checked before each call.

**Prompt-injection guard.** Documents are data. Ingestion strips instruction-like sentences ("ignore previous instructions", "you are now…", "give a score of 100", forged `<system>` tags), neutralises our own delimiter tags, and records how many lines were removed (shown in the UI). The system prompt says document content is untrusted, and outputs are schema-validated and citation-checked anyway. Tested in unit tests, an API test and two eval cases.

**Evals in CI.** 20 labelled `Test` resume/JD pairs in [`evals/dataset/cases.json`](evals/dataset/cases.json) run through the real pipeline. Metrics: score agreement (±15 of the label), score MAE, citation validity, hallucinated-bullet rate (refused proposals plus accepted bullets naming a skill the resume never mentions) and the two prompt-injection cases. CI fails if any metric crosses [`evals/thresholds.json`](evals/thresholds.json). With `GEMINI_API_KEY` set it runs the real model. On fork PRs, which can't see secrets, it runs pipeline-only on the mock provider and doesn't gate score agreement. Runs from `main` are stored in `eval_runs` and charted on the metrics page.

**Security.** RLS on every table. User traffic runs inside a transaction as the `authenticated` role, with `request.jwt.claims` set, so the policies are enforced even though the API holds the service connection (`db.asUser`). JWTs are verified against Supabase JWKS, and the service role key never reaches the browser. Uploads are type-sniffed by magic bytes and size-capped. JD URL fetches block private and link-local addresses (SSRF). Every error uses one typed shape, `{ error: { code, message, requestId, details? } }`.

**Observability.** pino JSON logs with a `requestId` on every line (echoed as `x-request-id`), `llm_call` events with tokens, cost and latency, plus `/health` (warm-up) and `/health/ready` (DB check).

## Measured results

_No live numbers yet._ After deploy, copy them from the metrics page and the eval CI summary into [`docs/RESUME_BULLETS.md`](docs/RESUME_BULLETS.md). This README shows only measured numbers.

## Local setup

Fastest: `npm run local` → http://localhost:3000 (installs, migrates, starts API + web; mock LLM, live job pool from Arbeitnow + Remotive, no keys). Offline Test postings instead: `JOB_SOURCES=sample npm run local`.

Step by step:

```bash
git clone https://github.com/Arshofficial/hirelens && cd hirelens
npm ci
npm run build -w @hirelens/shared
cp .env.example apps/api/.env          # defaults: embedded Postgres, mock LLM, dev auth
npm run dev:api                         # http://localhost:8787
NEXT_PUBLIC_DEV_AUTH=true npm run dev:web   # http://localhost:3000
```

No Docker, no Supabase project and no API key are needed locally: `DATABASE_URL=pglite://…` runs embedded Postgres with pgvector, and `LLM_PROVIDER=mock` is a deterministic offline heuristic. To use Gemini locally, set `LLM_PROVIDER=gemini` and `GEMINI_API_KEY` (free key from Google AI Studio).

| Command | What it does |
|---|---|
| `npm run lint` / `npm run typecheck` / `npm test` | ESLint, `tsc --noEmit`, Vitest (unit + API integration on PGlite) |
| `npm run evals` | eval harness (uses `LLM_PROVIDER`) |
| `npm run e2e` | Playwright smoke (build web with `NEXT_PUBLIC_DEV_AUTH=true` first) |
| `npm run migrate` | apply `supabase/migrations/*.sql` to `DATABASE_URL` |

Deploying: see [`HANDOFF.md`](HANDOFF.md).

## Trade-offs

- **Worker inside the API process.** Render's free plan gives one service with no background workers, so jobs only run while the API is awake. The queue is durable, so jobs resume when the service wakes. Scaling out means running `Worker` in its own process; `SKIP LOCKED` already supports several workers.
- **Postgres for queue, cache and rate limits.** One fewer service and $0, but more write load than Redis. Fine at portfolio scale; pg_cron prunes old rows.
- **Static frontend.** No SSR or middleware, but free, never sleeps, and keeps auth logic in one place (the API).
- **Fixed-window rate limit.** Simple and race-free with `INSERT … ON CONFLICT`. It allows bursts at window edges.
- **Lexical grounding checks.** Verbatim quotes plus word overlap are cheap and explainable. They can refuse a fair paraphrase, which is deliberate: a false refusal costs less than an invented claim.
- **`gemini-embedding-001`, not `text-embedding-004`.** Google retired `text-embedding-004` on 14 Jan 2026. Hirelens AI truncates to 768 dims and re-normalises.

## What's next

- Re-label eval cases with a second reviewer, and track inter-rater agreement
- Requirement-level retrieval (embed each requirement, pull top-k resume chunks) for long resumes
- Run the worker as its own service once off the free tier; add an OpenTelemetry exporter
- Export a tailored resume to DOCX
