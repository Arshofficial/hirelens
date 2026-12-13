# Free-tier limits tracker (first 50 users)

Last checked: 13 Dec 2026. Update this file whenever a limit is hit, a plan changes, or a provider changes its terms.
Status key: 🔴 blocks real users now · 🟠 will bite before 50 users · 🟢 fine for 50 users.

## Summary: what to fix, in order

| # | Fix | Why | Cost | Status |
|---|---|---|---|---|
| 1 | Custom SMTP (Brevo) for Supabase Auth emails | Default sender: 2 emails/hour, only to project team members | Free (needs a domain) | 🔴 |
| 2 | Gemini paid tier (billing account) | Free-tier daily request caps; UK/EU users need paid; free-tier data is used by Google | ~2.5–8¢ per active user/month | 🔴 |
| 3 | Own domain | Needed for Brevo sender, ceo@/support@ mailboxes, trust | ~$9–12/year | 🟠 |
| 4 | Watch Supabase database size (500 MB) | Job pool at 20,000 postings is the biggest table | Free; lower POOL_MAX_ROWS if needed | 🟠 |
| 5 | Backups | Free plan has no backups; a weekly `pg_dump` to storage is enough for now | Free | 🟠 |
| 6 | Render bandwidth and hours | Free hours 750/month per workspace; check bandwidth in Render's usage page | Free | 🟢 |

## Supabase (database, auth, file storage) — Free plan

| Limit | Value | Our use for 50 users | Status |
|---|---|---|---|
| Auth emails, default sender | 2 per hour, project team addresses only | Every sign-up and password reset needs one. A college group drop of 20 sign-ups in an hour fails for 18 people | 🔴 → custom SMTP |
| Auth emails with custom SMTP | 30 per hour by default (adjustable) | Fine for 50; raise before a big announcement | 🟢 after fix |
| Monthly active users | 50,000 | 50 | 🟢 |
| Database size | 500 MB | Pool ~12 KB per posting (text, search index, 768-dim embedding) → ~240 MB at the 20,000 cap; users ~1 MB each | 🟠 check dashboard weekly |
| File storage | 1 GB | Resumes ≤5 MB, 25 uploads/account cap; realistic ~0.5 MB × 2 per user = 50 MB | 🟢 |
| Egress | 5 GB/month | Small JSON API + resume downloads | 🟢 |
| Inactivity pause | Paused after 1 week idle | Pool refresh writes every 2 min, so never idle | 🟢 |
| Backups | None on Free | Data loss risk | 🟠 → weekly dump |
| Active projects | 2 per org | 1 | 🟢 |

## Google Gemini API — Free tier

| Limit | Value | Our use for 50 users | Status |
|---|---|---|---|
| Requests per day | Per project, per model; reset at midnight Pacific. Third-party reports (Dec 2026): ~20/day for the newest Flash models, ~500/day for Flash-Lite. Check AI Studio → Rate limits for our exact numbers | ~10–20 AI calls per active user per day → 500–1,000/day at 50 users | 🔴 |
| Embeddings | 1,000 requests/day (we keep 400 for the job pool) | Resume uploads + chat retrieval; keyword fallback when exhausted | 🟠 |
| Regions | Paid tier required for users in the UK, EU, Switzerland | UK launch planned | 🔴 for UK |
| Data use | Free tier content may be used to improve Google products | Resumes | 🔴 for privacy promise |
| Models | Check that GEMINI_GENERATION_MODEL (gemini-3.5-flash) and the fallback are still current; older 2.x models are being retired | — | 🟠 check |

Fix: link a billing account, then set a budget alert. Our own caps (200,000 tokens/user/day, 5,000,000/day overall) keep spend bounded.

## Render (API + web) — Hobby / free

| Limit | Value | Our use | Status |
|---|---|---|---|
| Free instance hours | 750/month per workspace | API kept awake 24/7 ≈ 744 h; the static site doesn't use instance hours | 🟢 but tight: a second free service would run out |
| Spin-down | After 15 min without traffic | Keep-alive ping every 10 min (GitHub Actions) | 🟢 |
| Memory / CPU | 512 MB, 0.1 CPU | Fine for 50 users; first sign of trouble: slow chat streams at the same time | 🟢 |
| Bandwidth | Check Render → Usage (plans changed in 2026) | — | 🟢 check monthly |

## Email (Brevo, after setup)

| Limit | Value | Our use | Status |
|---|---|---|---|
| Free sending | 300 emails/day | ~1–2 per sign-up | 🟢 |
| Sender | Verified domain needed for good delivery | No domain yet | 🟠 |

## Job sources (keys pasted in Render)

| Source | Limit | Our cap | Status |
|---|---|---|---|
| Adzuna | 250/day, 1,000/week, 2,500/month (evaluation key) | 240 / 950 / 2,400 | 🟢 |
| Jooble | ~500 requests per key (third-party report) | 450 total | 🟠 runs out in months, then the source stops |
| Himalayas, Remote OK, Greenhouse, Lever, Ashby | No key; must credit / link back | Paced refresh | 🟢 |

## WhatsApp (Vic) — on hold

Cloud API test number reaches only registered numbers; production needs a permanent token and a real number. Off until the four keys are set.

## What to check every week

- Supabase → Database → size (alert at 400 MB).
- Supabase → Auth → Logs for `over_email_send_rate_limit`.
- `/health/feed` → pool total and failing sources.
- AI Studio → Rate limits (429s) and, after billing, spend.
- Render → Usage (hours, bandwidth).
