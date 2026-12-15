# Hirelens AI — public launch audit

Date: 13 Dec 2026 · Build checked: `3966505` (live) plus fixes in this commit.
Method: code review of every API route, production config (render.yaml), live probes of the public API, dependency audit, full test runs (API 211 tests, browser 8 flows at phone/tablet/desktop).

Legend: 🔴 blocker before going public · 🟠 fix soon after launch · 🟢 fixed in this commit

---

## 1. Fixed in this commit 🟢

| # | Issue | Risk | Fix |
|---|---|---|---|
| F1 | No limit on all users' AI use together | A few accounts (or a script with many sign-ups) could use up the shared Gemini free quota for everyone | Whole-service daily cap `GLOBAL_DAILY_TOKEN_BUDGET` (default 5M tokens/day) on top of per-user budgets. Friendly "today's AI capacity reached" message. |
| F2 | No per-account storage limits | One account could fill the free 500 MB database or 1 GB file storage (unlimited chats up to 600 KB each, unlimited uploads) | Caps: 300 chats, 300 documents, 25 uploaded files per account (`MAX_CHATS_PER_USER`, `MAX_DOCUMENTS_PER_USER`, `MAX_UPLOADS_PER_USER`). |
| F3 | No way to delete an account | Required by India's DPDP Act (erasure) and GDPR; users expect it | New **Account** page: type your email → deletes all files, documents, reports, chats, tracker, referral data and the Supabase sign-in. |
| F4 | Job text from outside sources went into the Apply-with-AI prompt unfiltered | A posting could carry hidden instructions to the user's AI, which may control their browser | Instruction-like lines are stripped from job text before it goes into the prompt (same guard used for uploads). |
| F5 | `@hono/node-server` advisory (path decoding in static serving) | Low (Hirelens AI doesn't serve static files from the API) | Upgraded to 2.1.11; all tests pass, server boots. |

---

## 2. Blockers before going public 🔴

### B1. Sign-up and password emails will stop after 2 per hour
- Supabase's built-in email sender is for testing: 2 emails per hour for the whole project, and only to team members.
- At launch, confirmations and password resets will fail.
- Fix ($0): add a free SMTP provider (e.g. Brevo, Resend, Mailtrap) in Supabase → Authentication → Emails → SMTP settings, then raise the email rate limit.

### B2. Resumes go to Gemini's free tier
- On the free (unpaid) Gemini API, Google may use submitted content and responses to improve its products, and human reviewers may read them. Google's terms say not to send personal or sensitive information to the unpaid service.
- The free tier also can't be used for apps offered to users in the EU, Switzerland or the UK.
- Hirelens AI sends resumes (names, contact details, work history) to Gemini.
- Options:
  1. Turn on billing for the Google Cloud project (paid tier: prompts not used for training; pay per use, very small at this scale). Set a budget alert.
  2. Remove contact details before sending resume text to the AI.
  3. Until then: tell users clearly in the privacy policy, and block EU/UK sign-ups.

### B3. No privacy policy, terms of use or consent at sign-up
- Needed for trust, for Google sign-in approval later, and by the DPDP Act (main duties apply from 13 May 2027).
- Must cover: what's collected (resume, chats, email), why, AI providers used (Gemini; the user's own Claude/ChatGPT for Apply with AI), the 7-day private resume link, retention, deletion, contact person, 18+ only.
- Add a consent checkbox on sign-up linking to both pages.

### B4. No database backups
- Supabase's free plan has no backups. A bad migration or mistake loses every user's data.
- Fix ($0): weekly `pg_dump`, encrypted, stored privately (not as a GitHub artifact: artifacts on public repos can be downloaded). Or Supabase Pro ($25/month) for daily backups.

### B5. 1,506 LinkedIn jobs are public in the pool (`linkedin-manual`)
- Kept by decision on 13 Dec 2026. Risk remains: LinkedIn's terms forbid scraping and republishing; the file's own note said "not for public redistribution".
- Many of these have no job description, so matching and Apply with AI work poorly on them.
- Suggest: hide them from other users (show only to the admin), or replace with legal feeds (Adzuna/Jooble keys).

---

## 3. Fix soon after launch 🟠

| # | Issue | Suggested fix |
|---|---|---|
| S1 | No bot protection on sign-up | Turn on Supabase's free CAPTCHA (Cloudflare Turnstile or hCaptcha) for sign-up and password reset. |
| S2 | Admin access is by email (`ADMIN_EMAILS`) | Safe while the admin account exists and email confirmation is on. Harden: admin by user id, require confirmed email. |
| S3 | Only one AI provider in production | Add free Groq or OpenRouter keys in Render so chat keeps working when Gemini's daily quota runs out. |
| S4 | Next.js 15 depends on a PostCSS version with advisories | Build-time only for Hirelens AI (static export). Plan the Next 16 upgrade. |
| S5 | Email/time-zone/location sent as headers are trusted | Only affects ranking for that user; no fix needed, noted. |
| S6 | Job-URL fetch reads the whole page before checking size when no length header is sent | Stream with a 2 MB cut-off. |
| S7 | No error monitoring or alerts beyond the daily feed check | Free Sentry plan, or Render log alerts. |
| S8 | The single free Render instance (512 MB) runs the API, the worker and the pool refresh | Fine for early users. Watch memory; move the worker out when traffic grows. |
| S9 | Apply with AI link codes are honour-based | The code proves the prompt was used, not that the user applied. Fine for a tracker; don't base payments or referral rewards on it. |
| S10 | Supabase free projects pause after 7 days without activity | Covered by the 10-minute keep-alive ping; keep the GitHub workflow enabled. |

---

## 4. Checked and fine ✅
- Every `/v1` route needs a valid Supabase session; dev sign-in is refused in production. Live check: `/v1/postings` without a session → 4xx.
- Admin routes check admin; `/health/llm` is off in production (live check: 4xx).
- Users only see their own documents, reports, chats, applications (RLS plus user checks; tests cover cross-user access).
- Public endpoints reveal nothing private: `/health/feed` (counts only), `/public/referral/:code` (valid or not), `/share/resume/:token` (unguessable token, expires in 7 days).
- Uploads: 5 MB limit, file type checked by content (PDF/DOCX only), prompt-injection lines removed, AI output schema-checked.
- Job-URL fetching blocks private network addresses and redirects.
- Secrets live only in Render env vars; none in the repo.
- Phone, tablet and desktop layouts: nothing overflows any screen or pop-up (automated check).

---

## 5. Next steps, in order

1. **This week (blockers, all $0 except B2 option 1):** custom SMTP (B1) → privacy policy, terms, consent box (B3) → decide on Gemini paid tier or contact-detail removal (B2) → backups (B4) → decide on LinkedIn jobs (B5).
2. **Before the first campus drive:** CAPTCHA (S1), backup AI provider keys (S3), error monitoring (S7). Run one real Apply with AI with a job that has a description.
3. **Growth (docs/GROWTH_PLAN.md):** referral sign-ups are already counted; build payments (UPI first) when ready, then the referral rewards ledger (10%, $20 cash-out).
4. **Later:** Google sign-in (needs the privacy policy first), Next 16 upgrade, Adzuna/Jooble keys for more legal job sources.
