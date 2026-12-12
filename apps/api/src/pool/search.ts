import { JOB_CODE_RE, type PoolStatsDto, type PostingDetailDto, type PostingDto } from "@hirelens/shared";
import type { Deps } from "../deps.js";
import type { Queryable } from "../db/index.js";
import { AppError } from "../lib/errors.js";
import { sha256 } from "../lib/text.js";
import { enqueue } from "../services/queue.js";

const COLS = "id, job_code, source, title, company, location, remote, url, tags, posted_at, left(description, 600) as description";

type Row = { id: string; job_code: string; source: string; title: string; company: string; location: string; remote: boolean; url: string; tags: string[]; posted_at: Date | null; description: string; distance?: number };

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
    .replace(FILLER, " ")
    .replace(/[^\w+#.\s-]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => ALIASES[w] ?? w)
    .join(" ")
    .trim();
  return { text, remote };
}

/** Job ID → exact match; keywords → Postgres full-text search ranked by relevance then recency. */
export async function searchPostings(q: Queryable, args: { q?: string; remote?: boolean; limit: number; offset?: number }): Promise<{ postings: PostingDto[]; total: number; query: string }> {
  const raw = args.q?.trim() ?? "";
  const code = raw.match(JOB_CODE_RE)?.[0]?.toUpperCase();
  if (code) {
    const rows = await q.query<Row>(`select ${COLS} from public.postings where job_code = $1`, [code]);
    return { postings: rows.map(toPostingDto), total: rows.length, query: code };
  }
  const { text, remote: impliedRemote } = normalizeQuery(raw);
  const remote = args.remote ?? impliedRemote;
  // OR the terms so "react bengaluru" still finds React jobs elsewhere, ranked lower.
  const tsq = text ? text.split(" ").filter((w) => w.length > 1).map((w) => w.replace(/'/g, "")).join(" or ") : "";
  // Filter params first ($1 remote, $2 query) so the count query can reuse them.
  const all = text ? text.split(" ").filter((w) => w.length > 1).join(" ") : "";
  const filters: unknown[] = [remote ?? null, tsq || null];
  const where = "($1::boolean is null or remote = $1) and ($2::text is null or search @@ websearch_to_tsquery('english', $2))";
  // Rank: postings matching ALL terms first, then relevance (title > company/tags/location > body), decayed by age.
  const order = tsq
    ? `(case when search @@ plainto_tsquery('english', $5) then 1 else 0 end) desc,
       (ts_rank(search, websearch_to_tsquery('english', $2)) + case when to_tsvector('english', title) @@ websearch_to_tsquery('english', $2) then 0.5 else 0 end)
         / (1 + extract(epoch from now() - coalesce(posted_at, fetched_at)) / 2592000.0) desc`
    : "posted_at desc nulls last";
  const rows = await q.query<Row>(
    `select ${COLS} from public.postings where ${where} order by ${order} limit $3 offset $4`,
    tsq ? [...filters, args.limit, args.offset ?? 0, all] : [...filters, args.limit, args.offset ?? 0],
  );
  const [{ n } = { n: 0 }] = await q.query<{ n: number }>(`select count(*)::int as n from public.postings where ${where}`, filters);
  return { postings: rows.map(toPostingDto), total: Number(n), query: text || "latest" };
}

export async function getPosting(q: Queryable, idOrCode: string): Promise<PostingDetailDto> {
  const isCode = JOB_CODE_RE.test(idOrCode);
  const [r] = await q.query<Row & { full: string }>(
    `select ${COLS}, description as full from public.postings where ${isCode ? "job_code = upper($1)" : "id = $1::uuid"}`,
    [idOrCode],
  );
  if (!r) throw new AppError("NOT_FOUND", "Job posting not found (it may have expired from the pool)");
  return { ...toPostingDto(r), description: r.full };
}

/** Semantic search: resume chunk centroid vs posting embeddings (pgvector cosine). */
export async function postingsForResume(q: Queryable, userId: string, resumeId: string, limit: number): Promise<PostingDto[]> {
  const [doc] = await q.query<{ status: string }>("select status from public.documents where id = $1 and user_id = $2 and kind = 'resume'", [resumeId, userId]);
  if (!doc) throw new AppError("NOT_FOUND", "Resume not found");
  if (doc.status !== "ready") throw new AppError("CONFLICT", "Your resume is still processing — try again in a few seconds");
  const rows = await q.query<Row>(
    `with c as (select avg(embedding) as e from public.chunks where document_id = $1)
     select ${COLS}, (p.embedding <=> c.e) as distance
       from public.postings p, c
      where p.embedding is not null
      order by p.embedding <=> c.e
      limit $2`,
    [resumeId, limit],
  );
  return rows.map(toPostingDto);
}

/** Turn a pooled posting into one of the user's JD documents (idempotent) and queue its ingestion. */
export async function postingToJd(deps: Deps, userId: string, postingId: string): Promise<{ jdId: string; created: boolean }> {
  const p = await getPosting(deps.db, postingId);
  const hash = sha256(`posting:${p.id}`);
  return deps.db.asUser(userId, async (q) => {
    const [existing] = await q.query<{ id: string }>("select id from public.documents where user_id = $1 and content_hash = $2 and status <> 'failed'", [userId, hash]);
    if (existing) return { jdId: existing.id, created: false };
    const text = `${p.title}\n${p.company} · ${p.location}${p.remote ? " · Remote" : ""}\nJob ID: ${p.jobCode}\n\n${p.description}`;
    const [doc] = await q.query<{ id: string }>(
      `insert into public.documents (user_id, kind, title, source, source_url, raw_text, content_hash, posting_id)
       values ($1, 'jd', $2, 'posting', $3, $4, $5, $6) returning id`,
      [userId, `${p.title} – ${p.company}`.slice(0, 200), p.url, text, hash, p.id],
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
