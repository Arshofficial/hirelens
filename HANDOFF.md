# Hirelens AI — handoff to production

For the job-application agent that takes this repo from tested to live. Every step stays on free tiers. If any step asks for a card or a paid plan, **stop**: the free alternative is listed beside each step.

## Repo

- URL: `https://github.com/Arshofficial/hirelens` (create it **public**, then push this repo)
- Branch: `main`. Work happens on short-lived branches and merges to `main` by PR. Render auto-deploys on merge.
- Node 22, npm workspaces: `packages/shared`, `apps/api`, `apps/web`

## Environment variables (names only)

**API — Render service `hirelens-api`**

| Name | Required | Notes |
|---|---|---|
| `NODE_ENV` | yes | `production` |
| `DATABASE_URL` | yes | Supabase **Session pooler** URI, port 5432 (Render is IPv4-only, and Supabase's direct host is IPv6) |
| `SUPABASE_URL` | yes | `https://<ref>.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | yes | server only, never in the web build |
| `SUPABASE_JWT_SECRET` | no | only for legacy HS256 projects; new projects use JWKS automatically |
| `AUTH_MODE` | yes | `supabase` (`dev` is refused in production) |
| `WEB_ORIGINS` | yes | comma-separated, e.g. `https://hirelens-web.onrender.com` |
| `ADMIN_EMAILS` | no | comma-separated, unlocks global metrics |
| `LLM_PROVIDER` | yes | `gemini` |
| `GEMINI_API_KEY` | yes | Google AI Studio, free tier |
| `GEMINI_GENERATION_MODEL` | no | default `gemini-3.5-flash` |
| `GEMINI_EMBEDDING_MODEL` | no | default `gemini-embedding-001` |
| `EMBEDDING_DIM` | no | default `768`; must match `vector(768)` in the migration |
| `OPENAI_API_KEY`, `OPENAI_BASE_URL`, `OPENAI_GENERATION_MODEL`, `OPENAI_EMBEDDING_MODEL` | no | only if `LLM_PROVIDER=openai` |
| `LLM_FALLBACKS`, `GEMINI_FALLBACK_MODEL` | no | fallback chain when the primary fails (`auto` default) |
| `OPENROUTER_API_KEY`, `OPENROUTER_MODEL` | no | free fallback via OpenRouter |
| `GROQ_API_KEY`, `GROQ_GENERATION_MODEL`, `EMBEDDING_PROVIDER` | no | only if `LLM_PROVIDER=groq` (embeddings then come from `EMBEDDING_PROVIDER`) |
| `LLM_TIMEOUT_MS`, `PRICING_JSON` | no | tuning |
| `CACHE_TTL_HOURS`, `RATE_LIMIT_PER_MINUTE`, `LLM_RATE_LIMIT_PER_MINUTE`, `DAILY_TOKEN_BUDGET`, `DEMO_DAILY_TOKEN_BUDGET`, `MAX_UPLOAD_BYTES` | no | guardrails (defaults in `.env.example`) |
| `WORKER_ENABLED`, `WORKER_POLL_MS`, `JOB_MAX_ATTEMPTS`, `JOB_BACKOFF_BASE_MS` | no | queue tuning |
| `JOB_SOURCES` | yes | e.g. `arbeitnow,remotive,adzuna` (+ `greenhouse,lever,ashby` with lists below) |
| `ADZUNA_APP_ID`, `ADZUNA_APP_KEY`, `ADZUNA_COUNTRY` | no | free key at developer.adzuna.com; `in` for India |
| `ADZUNA_COUNTRIES` | no | several Adzuna countries with one key, e.g. `in,us,gb,ca,au,br` or `all` (19 countries); the ~250 calls/day free quota is spread across them |
| `JOOBLE_API_KEY`, `JOOBLE_LOCATIONS`, `JOOBLE_KEYWORDS` | no | free key on request at jooble.org/api/about; one search per location twice a day (South Asia, Gulf, etc.) |
| `JOBICY_GEOS` | no | Jobicy remote-job regions (no key), default `apac,emea,latam,usa,canada,uk,europe,anywhere` |
| `GREENHOUSE_BOARDS`, `LEVER_COMPANIES`, `ASHBY_ORGS` | no | comma lists of board slugs; check each one loads first |
| `CRON_SECRET` | yes | 32+ random chars; Render generates it from the blueprint |
| `POOL_ENABLED`, `POOL_TICK_MS`, `POOL_EMBED_BATCH` (20), `POOL_EMBED_MS` (15s), `POOL_MAX_AGE_DAYS`, `POOL_MAX_ROWS`, `POOL_DAILY_TOKEN_BUDGET` | no | pool tuning |
| `LOG_LEVEL`, `PORT`, `DB_POOL_MAX` | no | Render sets `PORT` |

**Web — Render static site `hirelens-web`** (baked in at build time)

| Name | Required | Notes |
|---|---|---|
| `NEXT_PUBLIC_API_URL` | yes | `https://hirelens-api-oop3.onrender.com` |
| `NEXT_PUBLIC_SUPABASE_URL` | yes | same as `SUPABASE_URL` |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | yes | anon / publishable key |
| `NEXT_PUBLIC_DEV_AUTH` | no | must be unset or `false` in production |

**GitHub Actions secrets and variables**

| Name | Kind | Notes |
|---|---|---|
| `GEMINI_API_KEY` | secret | turns on full evals; without it CI runs pipeline-only evals |
| `EVAL_DATABASE_URL` | secret | Supabase session pooler URI; stores eval runs from `main` |
| `API_URL` | variable | API base URL for the keep-alive workflow |

## Supabase setup (free plan)

1. Create a project at supabase.com (free plan, no card). Pick a region close to the Render region (Singapore for India).
2. **Database → Extensions:** enable `vector` and `pg_cron`.
3. **Connect → Session pooler:** copy the URI. This is `DATABASE_URL` and `EVAL_DATABASE_URL`.
4. **Project Settings → API:** copy the Project URL, the anon key and the service_role key.
5. **Authentication → Providers:**
   - Email: enabled (magic link is on by default).
   - Google: create an OAuth client in Google Cloud Console (free). Set its authorised redirect URI to `https://<ref>.supabase.co/auth/v1/callback`, then paste the client ID and secret into Supabase.
6. **Authentication → URL Configuration:** set Site URL to `https://hirelens-web.onrender.com` and add the redirect URL `https://hirelens-web.onrender.com/auth/callback/`.
7. Run the migrations (below). The `uploads` storage bucket is created by the migration, or by the API on first boot.

### Job pool refresh every 2 minutes (pg_cron + pg_net)

1. **Database → Extensions:** enable `pg_net` as well.
2. In the SQL editor, run the following, replacing the URL and the secret (use the same value as `CRON_SECRET` on Render):

```sql
select cron.schedule('hirelens-pool-tick', '*/2 * * * *', $$
  select net.http_post(
    url := 'https://hirelens-api-oop3.onrender.com/internal/pool/tick',
    headers := jsonb_build_object('x-cron-secret', '<CRON_SECRET>', 'content-type', 'application/json'),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000);
$$);
```

This keeps the free API awake 24/7: about 744 h/month of Render's 750 free instance hours. Don't run a second always-on free service in the same Render workspace. To stop the refresh, run `select cron.unschedule('hirelens-pool-tick');`.

**Check the refresh is really running** (should list a run every few minutes):

```sql
select jobname, schedule, active from cron.job where jobname = 'hirelens-pool-tick';
select status, return_message, start_time from cron.job_run_details
  where jobid = (select jobid from cron.job where jobname = 'hirelens-pool-tick')
  order by start_time desc limit 5;
select source, mode, fetched, inserted, ok, created_at from public.ingest_runs order by created_at desc limit 10;
```

If the job was scheduled with the old host (`hirelens-api.onrender.com`), unschedule it and run the block above again with the real host.

### Bulk import into the pool (admins)

`POST /v1/admin/postings/import` with an admin's bearer token (email listed in `ADMIN_EMAILS`) and a JSON body
`{ "source": "linkedin-manual", "postings": [RawPosting, ...] }` (up to 5,000 per call). Re-importing the same
`externalId`s updates rows instead of duplicating them. The data travels in the request only: keep harvested files
under the git-ignored `.data/` folder and never commit them. Imported rows age out with `POOL_MAX_AGE_DAYS` like any other posting.

`POOL_SOURCES_PER_TICK` (default 4) sets how many due sources each tick fetches, so long Greenhouse/Lever/Ashby lists keep up with the 2-minute tick.

## Render setup (free plan)

1. Push the repo to GitHub, then in Render choose **New → Blueprint** and point it at the repo. `render.yaml` creates `hirelens-api` (free web service) and `hirelens-web` (free static site).
2. Fill every `sync: false` variable when Render prompts for it.
3. The first deploy runs the migrations in the API build step: `node apps/api/dist/src/db/migrate.js`.
4. After both services are live:
   - set `WEB_ORIGINS` on the API to the real web URL
   - set `NEXT_PUBLIC_API_URL` on the web service to the real API URL
   - redeploy the web service (public env vars are baked in at build time)

## Migration commands

```bash
# from repo root, with DATABASE_URL pointing at the Supabase session pooler
npm ci && npm run build -w @hirelens/shared
DATABASE_URL='postgresql://…' npm run migrate
```

Migrations are plain SQL in `supabase/migrations/`, applied in order and tracked in `public.schema_migrations`. `supabase db push` works as well. `0000_local_shim.sql` is a no-op on Supabase.

## Running the evals

```bash
npm ci && npm run build -w @hirelens/shared
LLM_PROVIDER=gemini GEMINI_API_KEY=… AUTH_MODE=dev npm run evals         # full run, ~3–4 min (rate-limit friendly)
LLM_PROVIDER=mock AUTH_MODE=dev npm run evals                             # pipeline-only, seconds
EVAL_ONLY=injection-jd,frontend-strong LLM_PROVIDER=gemini … npm run evals  # subset
```

Results go to `evals/results/latest.json` and the CI job summary. With `EVAL_DATABASE_URL` set they're also stored in `eval_runs`. Thresholds are in `evals/thresholds.json`. **After the first real run, check the numbers and tune the thresholds**: they start as reasonable gates, not measured baselines. `EVAL_DELAY_MS` (default 4000 ms) spaces out calls to stay under Gemini free-tier rate limits.

## Known issues

- **Job sources haven't been tested against the live APIs.** The build environment had no network access to them. The adapters are unit-tested against each API's documented response shape. After deploy, open Job pool → "Sources and refresh status" and fix any source that shows an error.
- **Arbeitnow is mostly Europe and Remotive is remote-only.** For India coverage, add an Adzuna key (`ADZUNA_COUNTRY=in`) and Greenhouse/Lever/Ashby boards of India-hiring companies.
- **Remotive asks for only a few requests a day and a link back.** The adapter waits 6 h between calls, and each posting modal links to the original posting.

- **Cold starts.** The free Render API sleeps after 15 min idle, and the first request takes ~30–60 s. The UI shows a warming banner. Jobs queued while it sleeps run on wake.
- **Supabase free projects pause after ~7 days of no activity.** `.github/workflows/keepalive.yml` pings `/health/ready` (which hits the DB) every 3 days. Set the `API_URL` repo variable to enable it.
- **Gemini free tier.** Requests per minute and per day are limited. A 429 is retried with backoff, and a dead job shows in the UI and metrics. Google may use free-tier inputs to improve its products, so warn users not to upload sensitive resumes, or switch to a paid key or another provider later.
- **Eval labels are drafts.** One person labelled them. Review them before quoting agreement numbers.
- **Scanned (image-only) PDFs** have no text layer, so ingestion fails with a clear message. There's no OCR.
- **JD URL fetch.** Many job boards render with JavaScript or block bots. Pasting the text is the reliable path.
- **Cost is an estimate** at paid-tier list prices (`apps/api/src/llm/pricing.ts`). The free tier bills $0.
- **Screenshots** in the README come from the offline mock provider. Replace them after deploy.

## Go-live checklist

- [ ] Public repo `hirelens` created and pushed, CI green on `main`
- [ ] Supabase project created; `vector` and `pg_cron` enabled; Google and email auth configured; redirect URLs set
- [ ] `npm run migrate` applied to Supabase (or applied by the Render build)
- [ ] Render blueprint deployed; all required env vars set; `WEB_ORIGINS` and `NEXT_PUBLIC_API_URL` point at the real URLs
- [ ] `GET /health/ready` returns `{ ok: true, db: true, provider: "gemini" }`
- [ ] New account: sign up → confirm email → attach resume → search → match → tailor → track
- [ ] Sign in with Google and with a magic link; upload a PDF and a DOCX; run a match, tailor and chat
- [ ] Second account cannot see the first account's documents (RLS)
- [ ] `GEMINI_API_KEY` and `EVAL_DATABASE_URL` added as GitHub secrets; one eval run stored; metrics page shows it
- [ ] `API_URL` repo variable set (keep-alive)
- [ ] `pg_net` enabled and the `hirelens-pool-tick` cron scheduled; Job pool modal shows new `ingest_runs` every ~2 min
- [ ] Adzuna key added (India coverage); every source shows no error in the Job pool modal
- [ ] README: live links filled in, screenshots replaced with live ones
- [ ] `docs/RESUME_BULLETS.md` filled **only** with numbers read from the metrics page and the eval run
- [ ] Walkthrough video recorded from `docs/WALKTHROUGH_SCRIPT.md`


## Job sources by region (legal feeds only)

Hirelens AI only uses official APIs and public feeds. It does **not** scrape Naukri, Indeed, Monster,
LinkedIn, Rozee, Bdjobs, Bayt, GulfTalent, Zhaopin and similar sites: their terms prohibit automated
collection or commercial reuse, and they block bots.

| Region | Covered by | Key |
| --- | --- | --- |
| India | Adzuna (`in`), Jooble, company boards (Greenhouse/Lever/Ashby), admin import | Adzuna, Jooble (free) |
| Pakistan, Bangladesh, Nepal, Sri Lanka, Bhutan | Jooble searches per country; Jobicy APAC remote | Jooble (free) |
| Gulf (UAE, Saudi Arabia, Qatar, Kuwait, Oman, Bahrain) | Jooble; Jobicy EMEA remote | Jooble (free) |
| Europe | Arbeitnow, Adzuna (`de,fr,nl,pl,gb,…`), Jobicy Europe/UK | Adzuna (free) |
| USA, Canada, Australia, Brazil | Adzuna (`us,ca,au,br`), Jooble, Jobicy | Adzuna, Jooble (free) |
| China | No legal open feed found; global remote boards only | — |

Not used, on purpose: Himalayas (its API terms forbid feeding other job boards) and Careerjet (a
display API that needs each end user's IP, not meant for storing postings).

## Gemini free-tier quotas

- Embeddings (`gemini-embedding-001`): **1,000 requests per day** on the free tier, shared by everything.
- The pool's background indexing is capped at `POOL_EMBED_DAILY_LIMIT` (default 400/day), leaving the rest for users.
- If the daily quota still runs out, uploads and job prep **don't fail**: chunks are stored without vectors and the
  embed loop fills them in after the reset (00:00 UTC = 05:30 IST). Matching works meanwhile; resume ranking and
  chat search are a little less precise until then.
- When the quota is out, the embed loop sleeps until the reset instead of retrying.

## Always-on ($0)
- `.github/workflows/keepalive.yml` pings `/health/ready` every 10 min, so the free Render API never spins down (and the job pool keeps refreshing). One always-on free service is ~744 h/month, inside Render's 750 free instance hours. Don't add a second free web service, or both will run out before month end.
- Daily at 09:11 IST it reads `/health/feed` (public: counts and yes/no flags only) and fails, which makes GitHub email you, if no jobs were added in 24 h. The run's summary page shows the pool table.
- GitHub turns off scheduled workflows in a repo with no commits for 60 days. Re-enable it from the Actions tab if that happens.

## Apply with AI
- Job posting → "Apply with AI" → pick Claude or ChatGPT. Hirelens AI opens it in a new tab and copies a job-specific prompt (never shown in Hirelens AI).
- The user's own AI tailors the resume (truthful only) and returns a one-time code `HLA-XXXX-XXXX`. Pasting it in Hirelens AI marks the job applied and adds it to the tracker.
- Optional: paste the tailored resume back; Hirelens AI re-scores it with its own matcher (`/v1/applications/:id/tailored`).
- The prompt has strict session rules (one application per chat, no restating the setup, no other codes). A pasted prompt can't be enforced 100%: the server-side limits are the real guard — codes tied to one job and account, resume links expire in 7 days (`/share/resume/:token`), `APPLY_AI_DAILY_LIMIT` new jobs per 24 h (default 20).
- Migration `0007_apply_with_ai.sql` runs in the Render build step.

## Referrals
- Every user has a code (`HLR-XXXXXX`, table `referral_codes`). Sign-up has an optional "Referral code" box, checked live via public `GET /public/referral/:code` (valid or not, nothing else).
- The code is kept in the browser and in Supabase user metadata until the first sign-in, then `POST /v1/referrals/claim` links it (table `referrals`): one referrer per account, no self-referral, not after the first week.
- "Invite & earn" (sidebar) shows the code, a share link that pre-fills sign-up, and the sign-up count. Rewards start with paid plans (docs/GROWTH_PLAN.md).
- Migration `0008_referrals.sql`.

## Launch safety limits (env, all optional)
- `GLOBAL_DAILY_TOKEN_BUDGET` (default 5,000,000): all users' AI tokens per UTC day.
- `MAX_CHATS_PER_USER` 300 · `MAX_DOCUMENTS_PER_USER` 300 · `MAX_UPLOADS_PER_USER` 25.
- Account deletion: `DELETE /v1/me` with `{ confirm: <email> }` (Account page). Removes data, files and the Supabase sign-in.
- See docs/LAUNCH_AUDIT.md for what's still open before going public.

## More job sources (13 Dec 2026)
- Himalayas (`himalayas`, `HIMALAYAS_COUNTRIES`, default IN): free, no key; ~7.7K remote jobs open to India. Terms: visible credit with a link (shown on the job page), Apply uses their link unchanged, jobs shown only on Hirelens AI, expired jobs dropped.
- Remote OK (`remoteok`): free, no key; ~100 latest remote jobs. Terms: link back to the job on Remote OK and name it as the source.
- 37 more company boards (Greenhouse/Lever/Ashby), each checked to exist on 13 Dec 2026.
- If Render doesn't pick up render.yaml changes automatically, copy JOB_SOURCES, GREENHOUSE_BOARDS, LEVER_COMPANIES, ASHBY_ORGS, POOL_SOURCES_PER_TICK, HIMALAYAS_COUNTRIES from render.yaml into the service's Environment.

## Keyed free job APIs: limits (13 Dec 2026)
- Adzuna free key: 250 calls/day, 1,000/week, 2,500/month, meant for evaluation; larger use needs an agreement with Adzuna. Hirelens AI paces ~75 calls/day and stops at 240/day, 950/week, 2,400/30 days (`ADZUNA_MAX_PER_*`).
- Jooble free key: a small fixed number of requests (reported as 500 in total). Hirelens AI searches 7 locations every 3 days and stops at `JOOBLE_MAX_CALLS` (450).
- When a cap is reached the source is skipped quietly (not shown as failing) and checked again next interval. Jobs already in the pool stay until they're 45 days old.

## Apply with AI (native, 13 Dec 2026)
- Hirelens AI writes the application kit itself (`POST /v1/apply-ai/kit`): tailored resume, cover note, answers, from the user's real resume only. New skills not in the original are flagged as warnings. Hirelens AI then scores the tailored resume.
- Apply with Claude: the job goes into the user's queue; their own Claude reads it through the Hirelens AI connector (`/mcp/<private link>`, MCP over HTTP) and marks it applied. Link created on the Account page (stored as a hash). Form filling needs Claude in Chrome (paid Claude plans); on free plans Claude guides step by step.
- Apply with ChatGPT: copies job + tailored resume, opens ChatGPT; "Did you apply?" marks it in the tracker.
- Apply myself: open the job, resume as PDF (browser print), "Did you apply?".
- Migration `0010_native_apply.sql`. The older prompt/code endpoints remain but the UI no longer uses them.

## Offline handling (13 Dec 2026)
- `lib/network.ts`: online state from browser events + our own failed requests; checks `/health` every 5 s while offline.
- `lib/outbox.ts`: changes made offline (chat save/delete, application status, "applied") wait in localStorage and are sent in order when back (`NetworkBanner`). Newer change to the same item replaces the older one.
- `api()`: reads wait for the connection (up to 1 min) and retry; queued writes never fail on network loss.
- Composer draft kept per account in localStorage; sending while offline keeps the message in the box.
- Apply with AI: kit preparation resumes by itself after the connection returns.
- `public/sw.js`: the app opens offline (pages network-first, built assets cache-first). API calls are not cached.

## Vic, WhatsApp assistant (13 Dec 2026)
- Webhook: `GET/POST /webhooks/whatsapp` (Meta verify token + `X-Hub-Signature-256` check). Off until WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_APP_SECRET, WHATSAPP_VERIFY_TOKEN are set.
- Replies only to inbound messages (service messages in the 24-hour window). Discloses it's an AI first; STOP/START; 30 replies per person per day; own daily AI budget (`system:vic`).
- Sign-up link `…/login/?mode=signup&src=vic`; the web app records `signup_sources.source = 'vic'`. At VIC_SIGNUP_CAP (100) Vic stops sharing the link.
- Admin stats: `GET /v1/admin/vic` (counts only).
- Migration `0012_vic.sql`. Contacts deleted after 90 days without messages.


## 2026-12-14: moved to Supabase project `hirelens-v2` (Singapore)

The old project (`tdpveitaltxtooneupzy`, Tokyo) filled its 2 GB disk with write-ahead log and can't start on the free plan.
- New project ref `kjohmvueytofpxbrkbac` (ap-southeast-1). Auth Site URL and redirect `https://hirelens-web.onrender.com/**` are set.
- Migrations run in the Render build. The API schedules its own keep-awake ping (`hirelens-keepawake`, pg_cron + pg_net); no manual SQL.
- Job pool: no row cap, 45-day age prune only; full job texts are gzip chunk files (Terabox when `TERABOX_*` are set, else the `jobs` Storage bucket). Admins see in-app alerts when the Terabox session expires or the database nears `POOL_PAUSE_AT_DB_MB`.
- To bring back the old jobs once Supabase support recovers the old project: `npm run transfer-postings -w @hirelens/api` with `OLD_DATABASE_URL`, `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` set in the shell.
