# HireLens

**A job-match copilot that shows its receipts.** Upload a resume and job descriptions; HireLens scores the fit, cites the exact resume lines behind every claim, suggests resume bullets it can prove from your own words, and lets you chat with your documents — run like a production LLM system: background queue, cache, rate limits, token budgets, cost tracking, evals in CI.

- **Live app:** _add after first deploy_ — `https://hirelens-web.onrender.com`
- **API:** _add after first deploy_ — `https://hirelens-api.onrender.com/health`
- **Demo:** open the app → **Try the demo** (no sign-in, read-only, seeded `Test` data)

> Free hosting: the API sleeps after 15 min idle on Render's free plan. The UI pings `/health` and shows a "waking up" banner; the first request can take ~30–60 s.

## The problem

Candidates and recruiters paste resumes into chatbots and get confident scores with no evidence — and "tailored" bullets that quietly invent tools, numbers and titles. HireLens makes every claim checkable: scores come with verbatim quotes tied to resume chunks, and suggested bullets are refused unless a source chunk supports them.

## Screenshots

| Match report with verified citations + grounded bullets | Chat with inline sources |
|---|---|
| ![Report](docs/screenshots/report.png) | ![Chat](docs/screenshots/chat.png) |
| **Documents & background ingestion** | **LLM ops metrics** |
| ![Documents](docs/screenshots/documents.png) | ![Metrics](docs/screenshots/metrics.png) |

_Current screenshots are from a local run with the offline `mock` provider (`mock-heuristic-v1` shows in the report header). Replace with live Gemini screenshots after deploy: `node apps/web/e2e/screenshots.mjs`._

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
| LLM | Gemini `gemini-2.5-flash` (generation), `gemini-embedding-001` @ 768 dims (embeddings) |
| Tests | Vitest (unit + integration on embedded PGlite+pgvector), Playwright smoke, eval harness |

## LLM in production

**Structured output.** Match and tailoring calls use the provider's JSON-schema mode, then Zod-validate. Invalid output gets one repair retry with the validation errors; a second failure is a retryable job error. (`apps/api/src/llm/service.ts`)

**Grounding and citations.** Chunks are labelled `R1…`/`J1…` in the prompt. Every evidence quote is checked to appear *verbatim* (after normalisation) in the cited **resume** chunk; invalid quotes are dropped, and a "met" requirement left without evidence is downgraded to "partial". The report shows `valid/total` citations. (`services/grounding.ts`)

**Grounded tailoring.** A suggested bullet is shown only if it cites a chunk of this resume, its source quote is verbatim, every number in it exists in that chunk, and most of its content words come from the chunk. Everything else is listed as refused, with the reason.

**Queue.** A Postgres `jobs` table — no Redis. Workers claim with `UPDATE … WHERE id = (SELECT … FOR UPDATE SKIP LOCKED LIMIT 1)`. Retryable failures back off exponentially with jitter (`5s × 2^(n-1)`), and after `max_attempts` a job goes to `dead`. Permanent errors (bad input) go to `failed` at once. `idempotency_key` is unique: re-uploads and double-clicks return the existing job. Stale `running` jobs (instance recycled mid-job) are re-queued by the worker and by pg_cron. (`services/queue.ts`, `worker.ts`)

**Cache.** `sha256(provider + model + prompt version + system + prompt)` → `llm_cache` row with a TTL (default 7 days); embeddings are cached per text. Cache hits are logged as zero-cost calls, so the hit rate is measurable.

**Cost and latency.** Every call — success, failure or cache hit — writes a row to `llm_calls`: tokens in/out, estimated USD (paid-tier list prices; on the free tier the real bill is $0), latency, request ID. The metrics page computes p50/p95 with `percentile_cont`, cache hit rate, failed/dead jobs and cost per analysis.

**Rate limits and budgets.** Per-user fixed-window counters in Postgres (`rate_limits`): 20 req/min overall, 6/min for LLM routes. A daily token budget per user (`token_usage_daily`) is checked before each call; anonymous demo visitors get a smaller budget keyed by hashed IP.

**Prompt-injection guard.** Documents are data. Ingestion strips instruction-like sentences ("ignore previous instructions", "you are now…", "give a score of 100", forged `<system>` tags), neutralises our own delimiter tags, and records how many lines were removed (shown in the UI). The system prompt says document content is untrusted, and outputs are schema-validated and citation-checked anyway. Tested in unit tests, an API test and two eval cases.

**Evals in CI.** 20 labelled `Test` resume/JD pairs in [`evals/dataset/cases.json`](evals/dataset/cases.json) run through the real pipeline. Metrics: score agreement (±15 of the label), score MAE, citation validity, hallucinated-bullet rate (refused proposals plus accepted bullets naming a skill the resume never mentions) and the two prompt-injection cases. CI fails if any metric crosses [`evals/thresholds.json`](evals/thresholds.json). With `GEMINI_API_KEY` set it runs the real model. On fork PRs, which can't see secrets, it runs pipeline-only on the mock provider and doesn't gate score agreement. Runs from `main` are stored in `eval_runs` and charted on the metrics page.

**Security.** RLS on every table. User traffic runs inside a transaction as the `authenticated` role, with `request.jwt.claims` set, so the policies are enforced even though the API holds the service connection (`db.asUser`). JWTs are verified against Supabase JWKS, and the service role key never reaches the browser. Uploads are type-sniffed by magic bytes and size-capped. JD URL fetches block private and link-local addresses (SSRF). Every error uses one typed shape, `{ error: { code, message, requestId, details? } }`.

**Observability.** pino JSON logs with a `requestId` on every line (echoed as `x-request-id`), `llm_call` events with tokens, cost and latency, plus `/health` (warm-up) and `/health/ready` (DB check).

## Measured results

_No live numbers yet._ After deploy, copy them from the metrics page and the eval CI summary into [`docs/RESUME_BULLETS.md`](docs/RESUME_BULLETS.md). This README shows only measured numbers.

## Local setup

Fastest: `npm run local` → http://localhost:3000 (installs, seeds demo, starts API + web; mock LLM, no keys).

Step by step:

```bash
git clone https://github.com/Arshofficial/hirelens && cd hirelens
npm ci
npm run build -w @hirelens/shared
cp .env.example apps/api/.env          # defaults: embedded Postgres, mock LLM, dev auth
npm run seed                            # demo Test data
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
- **`gemini-embedding-001`, not `text-embedding-004`.** Google retired `text-embedding-004` on 14 Jan 2026. HireLens truncates to 768 dims and re-normalises.

## What's next

- Re-label eval cases with a second reviewer, and track inter-rater agreement
- Requirement-level retrieval (embed each requirement, pull top-k resume chunks) for long resumes
- Run the worker as its own service once off the free tier; add an OpenTelemetry exporter
- Export a tailored resume to DOCX
