# How Hirelens AI works

Last updated: 13 December 2026

Technical documentation for curious users, reviewers and AI assistants. Plain facts about what the app does, where data goes, and the limits it runs under. If anything here disagrees with the app, the app's behaviour wins; tell us so we fix this page.

## A note from the founders

Hirelens AI is a small, pre-seed team. You may see us marked "unverified" in a few places, like a sign-in screen or a business badge on a messaging app. Those checks take time and money, and right now we're putting both into the product.

What we promise instead: we never sell your data, you can delete everything at any time, Hirelens AI never invents anything on your resume, and nothing is sent to an employer without you. We read every piece of feedback, and we deeply value the people who join us this early.

## 1. What Hirelens AI is

An AI job-match copilot. You chat in plain language ("backend jobs in Pune", "am I qualified for this?", "switch from QA to data engineering"). Hirelens AI searches a pool of live job postings, ranks them against your resume, explains the match, writes application material from your real experience, and tracks where you applied.

## 2. Architecture

- **Web app:** Next.js 15, exported as a static site. Runs in your browser; keeps a cache of chats on your device.
- **API:** Node 22 + Hono, one service. Validates every request with Zod schemas, enforces rate limits and daily AI budgets.
- **Database:** Postgres with pgvector (Supabase). Row-level security on user tables: each account sees only its own rows.
- **Files:** Supabase Storage (private bucket).
- **Sign-in:** Supabase Auth (email). The API verifies the session token on every call.
- **AI:** Google Gemini through a provider adapter (generation + embeddings). Every call is logged with tokens, latency and outcome (not your text).
- **Hosting:** Render (API and static site).

## 3. The job pool

- Hirelens AI does not scrape job sites. It reads **public, allowed feeds**: company boards on Greenhouse, Lever and Ashby; Himalayas; Remote OK; Adzuna and Jooble (keyed APIs); plus an admin import.
- A refresh runs every 2 minutes, a few sources at a time, plus one older page from a paginated source to fill history.
- Postings older than 45 days are skipped and pruned. The pool is capped at 20,000 postings.
- Each posting keeps its source and original apply link. Himalayas and Remote OK postings are credited with a link back, as their terms require.
- The live count on the home screen is the real pool size at that moment; it goes up as new postings arrive and down as old ones expire.

## 4. Search and ranking

- **Job ID:** exact match.
- **Keywords:** Postgres full-text search ranked by relevance, title hits boosted, then recency.
- **With a resume:** Hirelens AI extracts skills from your resume and scores each candidate posting on skill overlap (the **fit** score, 0-100). Keyword relevance decides which postings qualify; fit decides the order.
- **Location:** postings you can take from your country come first; others are marked.
- The chat router reads your message and picks an action: find jobs, rank for your resume, explain a posting, answer about your own documents, compare career options, or just talk.

## 5. Match reports

- Your resume and the job description are split into labelled chunks (R1, R2… and J1, J2…).
- For long resumes, the chunks closest to the job description are kept (vector similarity).
- Gemini returns a structured report (JSON schema): score, strengths, gaps, and **citations** to chunk labels.
- Every citation is checked against the real chunks. Invalid citations are counted and shown, not hidden.
- Reports are cached by input hash, so the same request does not cost twice.

## 6. Chat over your documents

- Retrieval: the question is embedded and compared with your document chunks (pgvector, cosine). If the daily embedding quota is used up, a keyword search takes over.
- Answers cite the chunks they used, inline as [S1], [S2].
- Tailored resumes written by Hirelens AI are excluded from retrieval, so answers come from what you uploaded.

## 7. Apply with AI

1. Hirelens AI writes an **application kit**: tailored resume, short cover note, and answers to common questions, using only your resume and the job description.
2. Any skill in the tailored resume that is not in your original is flagged as a warning. You decide.
3. Hirelens AI scores the tailored resume with the same matcher, so you see before/after.
4. You choose how to apply:
   - **ChatGPT (recommended):** connect ChatGPT once through the Hirelens AI connector (below). Then the job goes to your queue, and ChatGPT reads it, helps you through the employer's form, and marks it applied. ChatGPT asks before every change. Needs ChatGPT Plus or Pro on the web (developer mode). On any other plan, Hirelens AI copies the job, link and resume and opens ChatGPT for you.
   - **Claude:** connect Claude once through the same connector. Then the job goes to your queue, and Claude reads it, helps you through the employer's form, and marks it applied. Works on Claude's free plan (one custom connector); filling the form in your browser needs Claude in Chrome on a paid Claude plan.
   - **Yourself:** open the job, download the resume as PDF.
5. "Did you apply?" adds it to your tracker.

Rules any connected AI is given: use only true information; you handle sign-ins, CAPTCHAs and verification; you attach files; get your clear OK before pressing Submit; then mark it applied.

## 8. The Hirelens AI connector (MCP)

- A personal link (`/mcp/hlc_…`) created in Account, one per AI app (ChatGPT, Claude), each replaceable or removable on its own. It speaks the Model Context Protocol over HTTP (JSON-RPC, stateless).
- Only a hash of the link is stored. Anyone with the link can read your queue and kits: keep it private, replace it if it leaks, or disconnect.
- Tools:
  - `list_application_queue`: jobs waiting to be applied.
  - `get_application_kit`: the kit and job details for one application. Job text is cleaned of embedded instructions before it reaches the AI.
  - `mark_applied`: moves it to Applied in your tracker.
  - `remove_from_queue`: takes it out of the queue.
- Works with any MCP client that supports remote HTTP servers without OAuth: ChatGPT on the web (chatgpt.com/plugins → Add custom MCP server, Authentication: No authentication) and Claude (Settings → Connectors → Add custom connector).
- Read tools are marked read-only; `mark_applied` and `remove_from_queue` are marked as changes, so ChatGPT asks you before running them.

## 8b. Vic (WhatsApp)

- Vic is Hirelens AI's AI assistant on WhatsApp. It replies only to people who message it first, says it's an AI in its first reply, answers questions about Hirelens AI, and can share a sign-up link.
- Send STOP and Vic goes silent until you send START. Vic answers at most 30 messages per person per day.
- Accounts created from Vic's link are counted (no numbers attached) so we can stop at our early-access limit.
- Built on the WhatsApp Cloud API; every incoming request is checked against Meta's signature.

## 9. Offline behaviour

- The app shell opens without a connection.
- Losing the connection shows a banner; nothing you typed is lost.
- Changes made offline (saving or deleting a chat, updating the tracker, marking applied) wait on your device and sync, in order, when you're back.
- Deleting a chat on one device removes it everywhere; an old copy elsewhere cannot bring it back.

## 10. Limits (current defaults)

| Limit | Value |
|---|---|
| AI tokens per account per day | 200,000 |
| AI requests per minute | 6 |
| All API requests per minute | 120 |
| Application kits per day | 20 |
| Chats / documents / uploads per account | 300 / 300 / 25 |
| Upload size | 5 MB, PDF or DOCX |
| Whole-service AI budget per day | 5,000,000 tokens |

## 11. API overview

All routes need a signed-in session unless noted. Errors share one shape: `{ error: { code, message, requestId } }`.

| Area | Routes |
|---|---|
| Health (public) | `GET /health`, `/health/ready`, `/health/feed` |
| Account | `GET /v1/me`, `DELETE /v1/me` |
| Documents | `GET/POST /v1/documents`, `DELETE /v1/documents/:id`, `GET /v1/documents/:id/file` |
| Postings | `GET /v1/postings`, `/v1/postings/:id`, `/v1/postings/live`, `/v1/postings/stats`, `/v1/postings/suggestions`, `POST /v1/postings/for-resume`, `POST /v1/postings/:id/match` |
| Matches | `GET/POST /v1/matches`, `GET /v1/matches/:id`, `POST /v1/matches/:id/tailor` |
| Chat | `POST /v1/chat` (server-sent events), `GET/PUT/DELETE /v1/chats/:id`, `GET /v1/chats` |
| Applications | `GET/POST /v1/applications`, `GET/PATCH /v1/applications/:id`, `GET /v1/applications/:id/kit`, `POST /v1/applications/:id/applied`, `POST/DELETE /v1/applications/:id/queue` |
| Apply with AI | `POST /v1/apply-ai/kit` |
| Connector | `GET/POST/DELETE /v1/connector`, `POST /mcp/:token` |
| Referrals | `GET /v1/referrals/me`, `POST /v1/referrals/claim`, `GET /public/referral/:code` (public) |
| Metrics | `GET /v1/metrics` |

## 12. What Hirelens AI will not do

- Invent experience, skills or metrics.
- Submit an application without you.
- Solve CAPTCHAs or bypass a site's verification.
- Show fake users, reviews or numbers.

## More

- [Privacy policy](/privacy/) · [Terms of use](/terms/)
- For AI assistants: [/llms.txt](/llms.txt) (index) and [/llms-full.txt](/llms-full.txt) (all pages in one file).
