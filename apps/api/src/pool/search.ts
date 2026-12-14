import { getJobText } from "./jobtext.js";
import { JOB_CODE_RE, type PoolStatsDto, type PostingDetailDto, type PostingDto } from "@hirelens/shared";
import type { Deps } from "../deps.js";
import type { Queryable } from "../db/index.js";
import { AppError } from "../lib/errors.js";
import { sha256 } from "../lib/text.js";
import { enqueue } from "../services/queue.js";
import { detectSkills, displaySkill, websearch } from "./suggest.js";
import { eligibility, eligibilityTier } from "./geo.js";

/** Rank for the user's location: home = their country (null = unknown); abroad = they asked for jobs abroad. */
export type HomeOpts = { home: string | null; abroad: boolean };
const NO_HOME: HomeOpts = { home: null, abroad: false };
const tagFor = (r: Row, home: string | null) =>
  home ? eligibility(home, { location: r.location, remote: r.remote, source: r.source, country: r.country }) : undefined;
/** Stable re-sort: jobs the user can take first (unless they asked for abroad), keeping the incoming order within a tier. */
function byEligibility<T>(items: T[], status: (x: T) => string | undefined, opts: HomeOpts): T[] {
  if (!opts.home || opts.abroad) return items;
  return items
    .map((x, i) => ({ x, i, t: eligibilityTier((status(x) ?? "unknown") as Parameters<typeof eligibilityTier>[0]) }))
    .sort((a, b) => a.t - b.t || a.i - b.i)
    .map((y) => y.x);
}

const COLS = "id, job_code, source, title, company, location, remote, country, url, tags, posted_at, left(description, 600) as description, skills";

type Row = { id: string; job_code: string; source: string; title: string; company: string; location: string; remote: boolean; country?: string | null; url: string; tags: string[]; posted_at: Date | null; description: string; skills?: string[]; distance?: number };

const snippet = (d: string) => d.replace(/\s+/g, " ").trim().slice(0, 220);

export function toPostingDto(r: Row): PostingDto {
  return {
    id: r.id,
    jobCode: r.job_code,
    source: r.source,
    title: r.title,
    company: r.company,
    location: r.location,
    remote: r.remote,
    url: r.url,
    tags: r.tags ?? [],
    postedAt: r.posted_at ? new Date(r.posted_at).toISOString() : null,
    snippet: snippet(r.description),
    ...(r.distance === undefined ? {} : { similarity: Math.max(0, Math.min(1, 1 - Number(r.distance))) }),
  };
}

// Common Indian city aliases so "bangalore" finds "Bengaluru".
const ALIASES: Record<string, string> = { bangalore: "bengaluru", gurgaon: "gurugram", bombay: "mumbai", madras: "chennai", calcutta: "kolkata", ncr: "delhi" };
const FILLER = /\b(find|show|search|me|any|some|jobs?|roles?|positions?|openings?|vacanc(?:y|ies)|postings?|opportunit(?:y|ies)|for|in|at|with|available|please|looking|hiring|i|want|need|a|an|the|latest|new)\b/gi;

export function normalizeQuery(q: string): { text: string; remote: boolean | undefined } {
  const remote = /\bremote\b/i.test(q) ? true : undefined;
  const text = q
    .toLowerCase()
    .replace(/\bremote\b/g, " ")
    // One word for the role, however it's written ("front end", "front-end" → frontend).
    .replace(/\bfront[\s-]+end\b/g, "frontend")
    .replace(/\bback[\s-]+end\b/g, "backend")
    .replace(/\bfull[\s-]+stack\b/g, "fullstack")
    .replace(FILLER, " ")
    .replace(/[^\w+#.\s-]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => ALIASES[w] ?? w)
    .join(" ")
    .trim();
  return { text, remote };
}

// Roles written several ways in job titles: "Frontend", "Front-End", "Front End".
const VARIANTS: Record<string, string> = {
  frontend: "(frontend | front <-> end)",
  backend: "(backend | back <-> end)",
  fullstack: "(fullstack | full <-> stack)",
};
/** One query word as a safe to_tsquery fragment ("node.js" → node <-> js; punctuation dropped). */
// "node" should find "Node.js" (one token in job text), and so on.
const JS_NAMES = new Set(["node", "next", "react", "vue", "nuxt", "nest", "express", "angular", "three", "d3", "ember", "backbone"]);

export function tsFragment(word: string): string {
  if (VARIANTS[word]) return VARIANTS[word]!;
  if (JS_NAMES.has(word)) return `(${word} | '${word}.js' | '${word}js')`;
  const parts = word.split(/[^a-z0-9]+/).filter(Boolean);
  if (parts.length <= 1) return parts[0] ?? "";
  // "next.js" is one token in a job's text; also accept it split up.
  const whole = word.replace(/[^a-z0-9.+#-]/g, "");
  return `('${whole}' | ${parts.join(" <-> ")})`;
}

// Generic role nouns: they decide the order (all terms first) but don't make a posting qualify on their own,
// so "frontend developer" doesn't return every developer job.
const GENERIC = new Set(["developer", "developers", "engineer", "engineers", "dev", "programmer", "software", "senior", "junior", "lead", "sr", "jr"]);

/** Job ID → exact match; keywords → Postgres full-text search ranked by relevance then recency. */
export async function searchPostings(
  q: Queryable,
  args: { q?: string; remote?: boolean; limit: number; offset?: number },
  opts: HomeOpts = NO_HOME,
): Promise<{ postings: PostingDto[]; total: number; query: string }> {
  const raw = args.q?.trim() ?? "";
  const code = raw.match(JOB_CODE_RE)?.[0]?.toUpperCase();
  const withTag = (r: Row): PostingDto => ({ ...toPostingDto(r), ...(opts.home ? { eligibility: tagFor(r, opts.home) } : {}) });
  if (code) {
    const rows = await q.query<Row>(`select ${COLS} from public.postings where job_code = $1`, [code]);
    return { postings: rows.map(withTag), total: rows.length, query: code };
  }
  // Location-aware: look at a wider window of the best keyword matches, then put the ones the user can take first.
  const reorder = Boolean(opts.home && !opts.abroad && !(args.offset ?? 0));
  const want = args.limit;
  if (reorder) args = { ...args, limit: Math.min(200, want * 5) };
  const { text, remote: impliedRemote } = normalizeQuery(raw);
  const remote = args.remote ?? impliedRemote;
  // OR the terms so "react bengaluru" still finds React jobs elsewhere, ranked lower.
  const words = text ? text.split(" ").filter((w) => w.length > 1) : [];
  const frags = words.map(tsFragment).filter(Boolean);
  const specific = words.filter((w) => !GENERIC.has(w)).map(tsFragment).filter(Boolean);
  const tsq = (specific.length ? specific : frags).join(" | ");
  // Filter params first ($1 remote, $2 query) so the count query can reuse them.
  const all = frags.join(" & ");
  const filters: unknown[] = [remote ?? null, tsq || null];
  const where = "($1::boolean is null or remote = $1) and ($2::text is null or search @@ to_tsquery('english', $2))";
  // Rank: postings matching ALL terms first, then relevance (title > company/tags/location > body), decayed by age.
  const order = tsq
    ? `(case when search @@ to_tsquery('english', $5) then 1 else 0 end) desc,
       (ts_rank(search, to_tsquery('english', $2)) + case when to_tsvector('english', title) @@ to_tsquery('english', $2) then 0.5 else 0 end)
         / (1 + extract(epoch from now() - coalesce(posted_at, fetched_at)) / 2592000.0) desc, id`
    : "posted_at desc nulls last, id";
  const rows = await q.query<Row>(
    `select ${COLS} from public.postings where ${where} order by ${order} limit $3 offset $4`,
    tsq ? [...filters, args.limit, args.offset ?? 0, all] : [...filters, args.limit, args.offset ?? 0],
  );
  const [{ n } = { n: 0 }] = await q.query<{ n: number }>(`select count(*)::int as n from public.postings where ${where}`, filters);
  const tagged = rows.map(withTag);
  const postings = reorder ? byEligibility(tagged, (x) => x.eligibility?.status, opts).slice(0, want) : tagged;
  return { postings, total: Number(n), query: text || "latest" };
}

export async function getPosting(q: Queryable, idOrCode: string): Promise<PostingDetailDto> {
  const isCode = JOB_CODE_RE.test(idOrCode);
  const [r] = await q.query<Row & { full: string; body_key: string | null }>(
    `select ${COLS}, description as full, body_key from public.postings where ${isCode ? "job_code = upper($1)" : "id = $1::uuid"}`,
    [idOrCode],
  );
  if (!r) throw new AppError("NOT_FOUND", "Job posting not found (it may have expired from the pool)");
  return { ...toPostingDto(r), description: await getJobText(r.body_key, r.full) };
}

/**
 * "Jobs that match my resume": hybrid ranking.
 *  1. skill overlap — skills detected in the resume that the posting asks for (explainable, works offline)
 *  2. semantic similarity — pgvector cosine between the resume and posting embeddings
 *  3. title bonus — the posting's title names one of the candidate's core skills/roles
 * Candidates come from both full-text search on the resume's skills and vector search.
 */
export async function postingsForResume(q: Queryable, userId: string, resumeId: string, limit: number, opts: HomeOpts = NO_HOME): Promise<PostingDto[]> {
  const [doc] = await q.query<{ status: string; raw_text: string | null }>(
    "select status, raw_text from public.documents where id = $1 and user_id = $2 and kind = 'resume'",
    [resumeId, userId],
  );
  if (!doc) throw new AppError("NOT_FOUND", "Resume not found");
  if (doc.status !== "ready") throw new AppError("CONFLICT", "Your resume is still processing — try again in a few seconds");
  const skills = detectSkills(doc.raw_text ?? "");

  const byFts = skills.length
    ? await q.query<Cand>(
        `with c as (select avg(embedding) as e from public.chunks where document_id = $1)
         select ${COLS}, p.description as full, (p.embedding <=> c.e::halfvec) as distance
           from public.postings p, c
          where p.search @@ websearch_to_tsquery('english', $2)
          order by ts_rank(p.search, websearch_to_tsquery('english', $2)) desc
          limit 200`,
        [resumeId, websearch(skills)],
      )
    : [];
  const byVec = await q.query<Cand>(
    `with c as (select avg(embedding) as e from public.chunks where document_id = $1)
     select ${COLS}, p.description as full, (p.embedding <=> c.e::halfvec) as distance
       from public.postings p, c
      where p.embedding is not null
      order by p.embedding <=> c.e::halfvec
      limit 100`,
    [resumeId],
  );
  const seen = new Map<string, Cand>();
  for (const r of [...byFts, ...byVec]) if (!seen.has(r.id)) seen.set(r.id, r);
  const scored = scoreForResume([...seen.values()], skills).map((x) => ({ ...x, e: tagFor(x.r, opts.home) }));
  scored.sort((a, b) => b.fit - a.fit);
  return byEligibility(scored, (x) => x.e?.status, opts)
    .slice(0, limit)
    .map(({ r, matched, fit, e }) => ({ ...toPostingDto(r), matchedSkills: matched.map(displaySkill), fit, ...(e ? { eligibility: e } : {}) }));
}

type Cand = Row & { full: string; distance: number | null };

/**
 * Fit 0–100, a quick estimate (the full match report is the real score): how much of what the job asks for the
 * resume has (50%), how many skills overlap at all (20%), semantic similarity (20%), a resume skill in the title (10%).
 * Measuring against the job's own skills keeps scores spread out instead of piling up at one number.
 */
function scoreForResume(rows: Cand[], skills: string[]) {
  return rows.map((r) => {
    // Skills were detected from the full text at ingest; older rows fall back to the stored summary.
    const postingSkills = new Set(r.skills?.length ? [...r.skills, ...detectSkills(r.title)] : detectSkills(`${r.title}\n${r.tags.join(" ")}\n${r.full}`));
    const matched = skills.filter((s) => postingSkills.has(s));
    const titleSkills = detectSkills(r.title).filter((s) => skills.includes(s));
    const coverage = postingSkills.size ? matched.length / Math.max(3, postingSkills.size) : 0;
    const breadth = Math.min(1, matched.length / 8);
    const raw = r.distance === null ? 0 : Math.max(0, 1 - Number(r.distance));
    const sim = Math.min(1, Math.max(0, (raw - 0.5) / 0.4)); // cosine similarity of related texts sits around 0.5–0.9
    const fit = Math.round(Math.min(95, 100 * (0.5 * Math.min(1, coverage) + 0.2 * breadth + 0.2 * sim + (titleSkills.length ? 0.1 : 0))));
    return { r, matched, fit };
  });
}

/** Skills and title of a ready resume (for personalising chat), or null. */
export async function resumeProfile(q: Queryable, userId: string, resumeId: string): Promise<{ title: string; skills: string[] } | null> {
  const [doc] = await q.query<{ title: string; status: string; raw_text: string | null }>(
    "select title, status, raw_text from public.documents where id = $1 and user_id = $2 and kind = 'resume'",
    [resumeId, userId],
  );
  if (!doc || doc.status !== "ready") return null;
  return { title: doc.title, skills: detectSkills(doc.raw_text ?? "").map(displaySkill).slice(0, 20) };
}

/**
 * Keyword search re-ranked for a resume: the query decides WHICH postings qualify (best keyword
 * matches first), the resume decides the order among them. Each result carries its fit score.
 */
export async function searchForResume(
  q: Queryable,
  userId: string,
  resumeId: string,
  query: string,
  limit: number,
  opts: HomeOpts & { byFit?: boolean } = NO_HOME,
): Promise<{ postings: PostingDto[]; total: number; query: string }> {
  const found = await searchPostings(q, { q: query, limit: opts.byFit ? 150 : 60 }, { ...opts, abroad: true });
  if (!found.postings.length || JOB_CODE_RE.test(query)) return { ...found, postings: found.postings.slice(0, limit) };
  const [doc] = await q.query<{ status: string; raw_text: string | null }>(
    "select status, raw_text from public.documents where id = $1 and user_id = $2 and kind = 'resume'",
    [resumeId, userId],
  );
  if (!doc || doc.status !== "ready") return { ...found, postings: found.postings.slice(0, limit) };
  const skills = detectSkills(doc.raw_text ?? "");
  const ids = found.postings.map((p) => p.id);
  const rows = await q.query<Cand>(
    `with c as (select avg(embedding) as e from public.chunks where document_id = $1)
     select ${COLS}, p.description as full, (p.embedding <=> c.e::halfvec) as distance
       from public.postings p, c where p.id = any($2::uuid[])`,
    [resumeId, ids],
  );
  const rank = new Map(ids.map((id, i) => [id, i]));
  const n = ids.length;
  const scored = scoreForResume(rows, skills).map((x) => ({
    ...x,
    // Plain search: keyword relevance leads and a strong fit lifts a posting. "…that suit me": fit leads.
    combined: opts.byFit ? x.fit + 5 * (1 - (rank.get(x.r.id) ?? n) / n) : 0.55 * x.fit + 45 * (1 - (rank.get(x.r.id) ?? n) / n),
  }));
  scored.sort((a, b) => b.combined - a.combined);
  const ranked = byEligibility(
    scored.map((x) => ({ ...x, e: tagFor(x.r, opts.home) })),
    (x) => x.e?.status,
    opts,
  );
  return {
    postings: ranked.slice(0, limit).map(({ r, matched, fit, e }) => ({ ...toPostingDto(r), matchedSkills: matched.map(displaySkill), fit, ...(e ? { eligibility: e } : {}) })),
    total: found.total,
    query: found.query,
  };
}

/** Turn a pooled posting into one of the user's JD documents (idempotent) and queue its ingestion. */
export async function postingToJd(deps: Deps, userId: string, postingId: string): Promise<{ jdId: string; created: boolean }> {
  const p = await getPosting(deps.db, postingId);
  const hash = sha256(`posting:${p.id}`);
  return deps.db.asUser(userId, async (q) => {
    const [existing] = await q.query<{ id: string; status: string }>(
      "select id, status from public.documents where user_id = $1 and content_hash = $2 order by (status <> 'failed') desc, created_at desc limit 1",
      [userId, hash],
    );
    if (existing?.status === "failed") {
      // An earlier attempt failed (e.g. the AI provider was rate-limited): prepare it again.
      await q.query("update public.documents set status = 'pending', error = null where id = $1", [existing.id]);
      await enqueue(q, { userId, type: "ingest", payload: { documentId: existing.id }, idempotencyKey: `ingest:${existing.id}:${Date.now()}`, maxAttempts: deps.env.JOB_MAX_ATTEMPTS });
      return { jdId: existing.id, created: true };
    }
    if (existing) return { jdId: existing.id, created: false };
    const text = `${p.title}\n${p.company} · ${p.location}${p.remote ? " · Remote" : ""}\nJob ID: ${p.jobCode}\n\n${p.description}`;
    const [doc] = await q.query<{ id: string }>(
      `insert into public.documents (user_id, kind, title, source, source_url, raw_text, content_hash, posting_id)
       values ($1, 'jd', $2, 'posting', $3, $4, $5, $6) returning id`,
      [userId, `${p.title} · ${p.company}`.slice(0, 200), p.url, text, hash, p.id],
    );
    await enqueue(q, { userId, type: "ingest", payload: { documentId: doc!.id }, idempotencyKey: `ingest:${doc!.id}`, maxAttempts: deps.env.JOB_MAX_ATTEMPTS });
    return { jdId: doc!.id, created: true };
  });
}

export async function poolStats(q: Queryable): Promise<PoolStatsDto> {
  const [t] = await q.query<{ total: number; embedded: number; added: number; newest: Date | null }>(
    `select count(*)::int as total, count(embedding)::int as embedded,
            count(*) filter (where fetched_at > now() - interval '24 hours')::int as added,
            max(posted_at) as newest from public.postings`,
  );
  const sources = await q.query<{ source: string; n: number; last_run_at: Date | null; last_error: string | null; backfill_page: number | null; backfill_done: boolean | null }>(
    `select s.source, coalesce(p.n, 0)::int as n, c.last_run_at, c.last_error, c.backfill_page, c.backfill_done
       from (select source from public.postings union select source from public.source_cursors where source <> '__lock__') s
       left join (select source, count(*) as n from public.postings group by source) p on p.source = s.source
       left join public.source_cursors c on c.source = s.source
      order by n desc`,
  );
  const runs = await q.query<{ source: string; mode: string; page: number | null; fetched: number; inserted: number; ok: boolean; created_at: Date }>(
    "select source, mode, page, fetched, inserted, ok, created_at from public.ingest_runs order by created_at desc limit 15",
  );
  return {
    total: Number(t?.total ?? 0),
    embedded: Number(t?.embedded ?? 0),
    addedLast24h: Number(t?.added ?? 0),
    newestPostedAt: t?.newest ? new Date(t.newest).toISOString() : null,
    sources: sources.map((s) => ({
      source: s.source,
      postings: Number(s.n),
      lastRunAt: s.last_run_at ? new Date(s.last_run_at).toISOString() : null,
      lastError: s.last_error,
      backfillPage: Number(s.backfill_page ?? 1),
      backfillDone: Boolean(s.backfill_done),
    })),
    recentRuns: runs.map((r) => ({ source: r.source, mode: r.mode, page: r.page, fetched: r.fetched, inserted: r.inserted, ok: r.ok, createdAt: new Date(r.created_at).toISOString() })),
  };
}
