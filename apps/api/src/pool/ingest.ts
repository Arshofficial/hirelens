import { SUMMARY_CHARS, bodyHash, putJobTexts, releaseJobTexts, summarize } from "./jobtext.js";
import { detectSkills } from "./suggest.js";
import type { Deps } from "../deps.js";
import { toVector, type Queryable } from "../db/index.js";
import { sha256 } from "../lib/text.js";
import { isDailyQuotaError, msUntilQuotaReset, quotaDay } from "../lib/quota.js";
import { addUsage } from "../services/limits.js";

/** Daily counter of pool posting embeddings (stored in token_usage_daily; one unit = one text). */
const POOL_EMBED_SUBJECT = "system:pool-embeds";
import { poolEvents, type PoolChange } from "./events.js";
import { enqueue } from "../services/queue.js";
import type { JobSource, RawPosting } from "./sources.js";

const LOCK = "__lock__";
const B32 = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** Stable short public Job ID derived from source + external id, e.g. HL-7K2QX9M. */
export function jobCode(source: string, externalId: string): string {
  const h = sha256(`${source}:${externalId}`);
  let out = "";
  for (let i = 0; i < 7; i++) out += B32[parseInt(h.slice(i * 2, i * 2 + 2), 16) % B32.length];
  return `HL-${out}`;
}

type Cursor = { source: string; last_run_at: Date | null; backfill_page: number; backfill_done: boolean };

export type RunResult = { source: string; mode: "new" | "backfill"; page: number; fetched: number; inserted: number; embedded: number; error?: string; skipped?: "quota" };
export type TickResult = { status: "locked" | "idle" | "ran" | "paused"; runs: RunResult[]; embedded: number };

/** Hard limits on calls to keyed free APIs (per source-key prefix): rolling day / 7 days / 30 days / ever. */
export type CallCap = { day?: number; week?: number; month?: number; total?: number };
export type PoolOptions = {
  embedBatch: number;
  maxAgeDays: number;
  /** Ignored: no row cap. Postings are removed only when older than maxAgeDays. */
  maxRows?: number;
  /** Pause fetching (never delete) while the database is larger than this, so the disk can't fill. */
  pauseAtDbMb?: number;
  budget: number;
  sourcesPerTick?: number;
  embedDailyLimit?: number;
  callCaps?: Record<string, CallCap>;
};

/**
 * One refresh tick (every ~2 minutes):
 *  1. take a DB lease so only one instance ingests at a time
 *  2. pick the source that is due and least recently run; fetch its NEWEST page
 *  3. if that produced no new postings, BACKFILL: fetch the next older page of a paginated source
 *  4. embed a small batch of un-embedded postings (keeps free-tier embedding quota in check)
 *  5. prune old postings (hourly)
 */
export class PoolIngestor {
  private lastPrune = 0;
  constructor(
    private readonly deps: Deps,
    private readonly sources: JobSource[],
    private readonly opts: PoolOptions,
  ) {}

  private async acquire(): Promise<boolean> {
    const rows = await this.deps.db.query(
      `insert into public.source_cursors (source, updated_at) values ($1, now())
       on conflict (source) do update set updated_at = now()
         where public.source_cursors.updated_at < now() - interval '5 minutes'
       returning source`,
      [LOCK],
    );
    return rows.length > 0;
  }

  private async release() {
    await this.deps.db.query("update public.source_cursors set updated_at = 'epoch' where source = $1", [LOCK]);
  }

  private async cursors(): Promise<Map<string, Cursor>> {
    const rows = await this.deps.db.query<Cursor>("select source, last_run_at, backfill_page, backfill_done from public.source_cursors where source <> $1", [LOCK]);
    return new Map(rows.map((r) => [r.source, r]));
  }

  /**
   * Postings that kept only their summary (the text store was down when they were saved) heal when their
   * source sends them again. Board sources resend every job each refresh; for page-by-page feeds this walks
   * the older pages once more. Returns how many sources were reset.
   */
  async healTruncated(): Promise<number> {
    const rows = await this.deps.db.query<{ source: string }>(
      `update public.source_cursors set backfill_page = 1, backfill_done = false, updated_at = now()
        where source in (select distinct source from public.postings where body_key is null and length(description) >= $1)
          and backfill_done
        returning source`,
      [SUMMARY_CHARS],
    );
    return rows.length;
  }

  /** Database size in MB (0 where the size can't be read). */
  async dbSizeMb(): Promise<number> {
    try {
      const [r] = await this.deps.db.query<{ mb: number }>("select (pg_database_size(current_database()) / 1048576)::int as mb");
      return Number(r?.mb ?? 0);
    } catch {
      return 0;
    }
  }

  /** True while some source has never run or a free feed is still loading older pages. */
  catchingUp = true;

  async tick(now = new Date()): Promise<TickResult> {
    if (!this.sources.length) return { status: "idle", runs: [], embedded: 0 };
    if (!(await this.acquire())) return { status: "locked", runs: [], embedded: 0 };
    try {
      // Disk guard: stop adding while the database is near the free disk, keep serving and pruning.
      const limit = this.opts.pauseAtDbMb ?? 0;
      if (limit > 0) {
        const mb = await this.dbSizeMb();
        if (mb >= limit) {
          this.deps.log.warn({ mb, limit }, "pool_paused_disk_guard");
          if (now.getTime() - this.lastPrune > 3600_000) {
            await this.prune();
            this.lastPrune = now.getTime();
          }
          return { status: "paused", runs: [], embedded: 0 };
        }
      }
      const cur = await this.cursors();
      const lastRun = (s: JobSource) => cur.get(s.key)?.last_run_at?.getTime() ?? 0;
      const due = this.sources.filter((s) => now.getTime() - lastRun(s) >= s.minIntervalMs).sort((a, b) => lastRun(a) - lastRun(b));
      const results: RunResult[] = [];

      // Fetch the newest page from up to `sourcesPerTick` due sources (oldest-run first), so a
      // long list of company boards keeps up with a 2-minute tick instead of queueing behind each other.
      const batch = due.slice(0, Math.max(1, this.opts.sourcesPerTick ?? 1));
      let anyNew = false;
      for (const src of batch) {
        const r = await this.run(src, "new", 1, now);
        results.push(r);
        if (r.inserted > 0) anyNew = true;
      }
      // Every refresh also loads one older page from a free, key-less feed that's still filling in
      // (least recently run first), so a large feed lands in hours, not days. Keyed providers with call
      // caps (Adzuna, Jooble) only fetch their newest page, so their quota isn't spent on old listings.
      void anyNew;
      const capped = (key: string) => Object.keys(this.opts.callCaps ?? {}).some((prefix) => key.startsWith(prefix));
      const filling = this.sources.filter((s) => s.paginated && !cur.get(s.key)?.backfill_done && !capped(s.key)).sort((a, b) => lastRun(a) - lastRun(b));
      // Catching up (a new database, or after downtime): several older pages per refresh instead of one.
      const catchingUp = this.sources.some((s) => !cur.get(s.key)) || filling.length > 0;
      for (const back of filling.slice(0, catchingUp ? 3 : 1)) {
        if (!batch.length) break;
        results.push(await this.run(back, "backfill", (cur.get(back.key)?.backfill_page ?? 1) + 1, now));
      }
      this.catchingUp = this.sources.some((s) => !cur.get(s.key) && !batch.includes(s)) || filling.length > 0;

      const inserted = results.reduce((n, r) => n + r.inserted, 0);
      if (inserted > 0) {
        const [row] = await this.deps.db.query<{ n: number }>("select count(*)::int as n from public.postings");
        poolEvents.emit("change", { total: Number(row?.n ?? 0), inserted, at: new Date().toISOString() } satisfies PoolChange);
      }
      const embedded = await this.embedBatch();
      if (results.length) results[results.length - 1]!.embedded = embedded;
      if (now.getTime() - this.lastPrune > 3600_000) {
        this.lastPrune = now.getTime();
        await this.prune();
      }
      return { status: results.length ? "ran" : "idle", runs: results, embedded };
    } finally {
      await this.release();
    }
  }

  /** True when calls to this provider have reached any of its caps (counted per UTC day in token_usage_daily). */
  async overCap(prefix: string): Promise<boolean> {
    const cap = this.opts.callCaps?.[prefix];
    if (!cap) return false;
    const [r] = await this.deps.db.query<{ day: number; week: number; month: number; total: number }>(
      `select coalesce(sum(tokens) filter (where day >= (now() at time zone 'utc')::date), 0)::int as day,
              coalesce(sum(tokens) filter (where day > (now() at time zone 'utc')::date - 7), 0)::int as week,
              coalesce(sum(tokens) filter (where day > (now() at time zone 'utc')::date - 30), 0)::int as month,
              coalesce(sum(tokens), 0)::int as total
         from public.token_usage_daily where subject = $1`,
      [`system:calls:${prefix}`],
    );
    if (!r) return false;
    return (
      (cap.day !== undefined && r.day >= cap.day) ||
      (cap.week !== undefined && r.week >= cap.week) ||
      (cap.month !== undefined && r.month >= cap.month) ||
      (cap.total !== undefined && r.total >= cap.total)
    );
  }

  private async run(src: JobSource, mode: "new" | "backfill", page: number, now: Date): Promise<RunResult> {
    const t0 = performance.now();
    const out: RunResult = { source: src.key, mode, page, fetched: 0, inserted: 0, embedded: 0 };
    const capPrefix = Object.keys(this.opts.callCaps ?? {}).find((p) => src.key.startsWith(p));
    if (capPrefix && (await this.overCap(capPrefix))) {
      // Free quota for this provider is used up for now: skip quietly and check again next interval.
      await this.deps.db.query(
        `insert into public.source_cursors (source, last_run_at, updated_at) values ($1, $2, now())
         on conflict (source) do update set last_run_at = excluded.last_run_at, updated_at = now()`,
        [src.key, now],
      );
      out.skipped = "quota";
      return out;
    }
    if (capPrefix) await addUsage(this.deps.db, `system:calls:${capPrefix}`, 1);
    try {
      const { postings, hasMore } = await src.fetchPage(page, AbortSignal.timeout(20_000));
      out.fetched = postings.length;
      out.inserted = await this.upsert(src.key, postings);
      await this.deps.db.query(
        `insert into public.source_cursors (source, last_run_at, last_new_at, backfill_page, backfill_done, last_error, updated_at)
         values ($1, $2, $3, $4, $5, null, now())
         on conflict (source) do update set
           last_run_at = excluded.last_run_at,
           last_new_at = coalesce(excluded.last_new_at, public.source_cursors.last_new_at),
           backfill_page = case when $6 = 'backfill' then excluded.backfill_page else public.source_cursors.backfill_page end,
           backfill_done = case when $6 = 'backfill' then excluded.backfill_done when not $7::boolean then true else public.source_cursors.backfill_done end,
           last_error = null, updated_at = now()`,
        [src.key, now, out.inserted > 0 ? now : null, mode === "backfill" ? page : 1, mode === "backfill" ? !hasMore : !src.paginated, mode, src.paginated],
      );
    } catch (e) {
      out.error = (e as Error).message.slice(0, 300);
      await this.deps.db.query(
        `insert into public.source_cursors (source, last_run_at, last_error, updated_at) values ($1, $2, $3, now())
         on conflict (source) do update set last_run_at = excluded.last_run_at, last_error = excluded.last_error, updated_at = now()`,
        [src.key, now, out.error],
      );
      this.deps.log.warn({ source: src.key, mode, page, err: out.error }, "pool_source_failed");
    }
    await this.deps.db.query(
      "insert into public.ingest_runs (source, mode, page, fetched, inserted, ok, error, ms) values ($1,$2,$3,$4,$5,$6,$7,$8)",
      [src.key, mode, page, out.fetched, out.inserted, !out.error, out.error ?? null, Math.round(performance.now() - t0)],
    );
    this.deps.log.info({ source: src.key, mode, page, fetched: out.fetched, inserted: out.inserted }, "pool_tick");
    return out;
  }

  /** Upsert postings; returns how many were genuinely new. */
  async upsert(source: string, postings: RawPosting[], q: Queryable = this.deps.db): Promise<number> {
    let inserted = 0;
    // Same age rule as prune(): don't add what the next hourly prune would delete. Without this, boards that
    // list old-but-open roles re-insert them every refresh and prune removes them again, so the total swings.
    const cutoff = Date.now() - this.opts.maxAgeDays * 86_400_000;
    const fresh = postings.filter((p) => p.externalId && p.title && p.url && !(p.postedAt && p.postedAt.getTime() < cutoff));
    if (!fresh.length) return 0;
    // What we already hold for this page: unchanged texts aren't uploaded again.
    const known = new Map(
      (
        await q.query<{ external_id: string; body_hash: string | null; body_key: string | null }>(
          "select external_id, body_hash, body_key from public.postings where source = $1 and external_id = any($2::text[])",
          [source, fresh.map((p) => p.externalId)],
        )
      ).map((r) => [r.external_id, r]),
    );
    // Full texts that are new or changed go up together, as one chunk file.
    const prepared = fresh.map((p) => {
      const full = p.description ?? "";
      return { p, code: jobCode(source, p.externalId), full, hash: bodyHash(full), had: known.get(p.externalId) };
    });
    // Upload when the text is new or changed, or when an earlier upload failed (row kept only its summary).
    const needsUpload = (x: (typeof prepared)[number]) => x.had?.body_hash !== x.hash || (!x.had?.body_key && x.full.length > SUMMARY_CHARS);
    const keys = await putJobTexts(prepared.filter(needsUpload).map((x) => ({ code: x.code, text: x.full })));
    const replaced: string[] = [];
    for (const { p, code, full, hash, had } of prepared) {
      try {
        // Unchanged text keeps its file; changed text gets the new one (or none: the summary until the next try).
        const key = keys.get(code) ?? (had?.body_hash === hash ? had.body_key : null);
        const skills = detectSkills(`${p.title}\n${p.tags.join(" ")}\n${full}`).slice(0, 40);
        const [row] = await q.query<{ inserted: boolean }>(
          `insert into public.postings (job_code, source, external_id, title, company, location, remote, country, url, description, tags, posted_at, skills, body_key, body_hash)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
           on conflict (source, external_id) do update set
             title = excluded.title, company = excluded.company, location = excluded.location, remote = excluded.remote,
             url = excluded.url, description = excluded.description, tags = excluded.tags, skills = excluded.skills,
             body_key = excluded.body_key, body_hash = excluded.body_hash,
             posted_at = coalesce(excluded.posted_at, public.postings.posted_at), fetched_at = now(),
             embedding = case when public.postings.body_hash is not distinct from excluded.body_hash and public.postings.title = excluded.title
                              then public.postings.embedding else null end
           -- Only rewrite a row when the posting actually changed. Rewriting every unchanged row on each refresh
           -- filled the free database's disk with its write log.
           where (public.postings.title, public.postings.company, public.postings.location, public.postings.remote,
                  public.postings.url, public.postings.body_hash, public.postings.tags, public.postings.body_key)
                 is distinct from
                 (excluded.title, excluded.company, excluded.location, excluded.remote,
                  excluded.url, excluded.body_hash, excluded.tags, excluded.body_key)
              or (excluded.posted_at is not null and public.postings.posted_at is distinct from excluded.posted_at)
           returning (xmax = 0) as inserted`,
          [code, source, p.externalId, p.title.slice(0, 300), p.company.slice(0, 200), p.location.slice(0, 200), p.remote, p.country ?? null, p.url, summarize(full), p.tags, p.postedAt, skills, key, hash],
        );
        if (row?.inserted) inserted++;
        if (row && had?.body_key && had.body_key !== key) replaced.push(had.body_key);
      } catch (e) {
        this.deps.log.warn({ source, externalId: p.externalId, err: (e as Error).message }, "posting_upsert_failed");
      }
    }
    // Chunk files that no posting uses any more.
    if (replaced.length) await releaseJobTexts(q, replaced).catch(() => 0);
    return inserted;
  }

  /** Embed a few postings per tick so semantic resume→job search improves steadily. */
  private embedding = false;
  private embedPauseUntil = 0;
  private embedFailures = 0;

  async embedBatch(): Promise<number> {
    if (this.opts.embedBatch <= 0 || this.embedding || Date.now() < this.embedPauseUntil) return 0;
    this.embedding = true;
    try {
      return await this.embedOnce();
    } finally {
      this.embedding = false;
    }
  }

  private async embedOnce(): Promise<number> {
    // Users' uploads and matches share the AI quota: let them go first.
    const [busy] = await this.deps.db.query<{ n: number }>("select count(*)::int as n from public.jobs where status in ('queued', 'running')");
    if (Number(busy?.n ?? 0) > 0) return 0;
    const ctx = { userId: null, subject: "system:pool", requestId: "pool", budget: this.opts.budget };
    const model = this.deps.llm.embedder.embeddingModel;
    try {
      // 1) Users' document chunks stored without vectors (quota was out when they uploaded) come first.
      const chunks = await this.deps.db.query<{ id: string; content: string }>(
        "select id, content from public.chunks where embedding is null order by id limit $1",
        [this.opts.embedBatch],
      );
      if (chunks.length) {
        const vectors = await this.deps.llm.embed(chunks.map((c) => c.content), "document", ctx);
        for (let i = 0; i < chunks.length; i++)
          await this.deps.db.query("update public.chunks set embedding = $2::vector, embedding_model = $3 where id = $1", [chunks[i]!.id, toVector(vectors[i]!), model]);
        this.embedFailures = 0;
        return chunks.length;
      }

      // 2) Pool postings, within their own daily allowance so users always keep quota for uploads.
      // Counted per Pacific day, the same day Google uses for the free-tier limit.
      const subject = `${POOL_EMBED_SUBJECT}:${quotaDay()}`;
      const [u] = await this.deps.db.query<{ n: number }>("select coalesce(sum(tokens), 0)::int as n from public.token_usage_daily where subject = $1", [subject]);
      const used = Number(u?.n ?? 0);
      const room = Math.min(this.opts.embedBatch, (this.opts.embedDailyLimit ?? 400) - used);
      if (room <= 0) return 0;
      const rows = await this.deps.db.query<{ id: string; title: string; company: string; location: string; description: string }>(
        "select id, title, company, location, description from public.postings where embedding is null order by posted_at desc nulls last limit $1",
        [room],
      );
      if (!rows.length) return 0;
      const vectors = await this.deps.llm.embed(
        rows.map((r) => `${r.title} at ${r.company} (${r.location})\n${r.description.slice(0, 800)}`),
        "document",
        ctx,
      );
      await addUsage(this.deps.db, subject, rows.length);
      for (let i = 0; i < rows.length; i++) {
        await this.deps.db.query("update public.postings set embedding = $2::halfvec, embedding_model = $3 where id = $1", [rows[i]!.id, toVector(vectors[i]!), model]);
      }
      this.embedFailures = 0;
      return rows.length;
    } catch (e) {
      this.embedFailures++;
      // A used-up daily quota won't come back until it resets: wait until then instead of retrying.
      const waitMs = isDailyQuotaError(e) ? msUntilQuotaReset() : Math.min(600_000, 30_000 * 2 ** (this.embedFailures - 1));
      this.embedPauseUntil = Date.now() + waitMs;
      this.deps.log.warn({ err: (e as Error).message.slice(0, 300), retryInMs: waitMs }, "pool_embed_failed");
      return 0;
    }
  }

  /**
   * After an embedding-model change: drop posting vectors from the old model (re-embedded in batches)
   * and queue re-ingestion of users' documents whose chunks used the old model.
   */
  async reconcileEmbeddings(): Promise<{ postings: number; documents: number }> {
    const model = this.deps.llm.embedder.embeddingModel;
    const p = await this.deps.db.query(
      "update public.postings set embedding = null, embedding_model = null where embedding is not null and embedding_model is distinct from $1 returning id",
      [model],
    );
    const docs = await this.deps.db.query<{ document_id: string; user_id: string }>(
      // Chunks stored without vectors (quota) are filled in by the embed loop, not re-ingested.
      "select distinct document_id, user_id from public.chunks where embedding is not null and embedding_model is distinct from $1",
      [model],
    );
    for (const d of docs) {
      await enqueue(this.deps.db, { userId: d.user_id, type: "ingest", payload: { documentId: d.document_id }, idempotencyKey: `reembed:${d.document_id}:${model}` });
    }
    if (p.length || docs.length) this.deps.log.info({ model, postings: p.length, documents: docs.length }, "embeddings_reconciled");
    return { postings: p.length, documents: docs.length };
  }

  async prune(): Promise<void> {
    // Only age removes a posting: older than maxAgeDays (by posted date, else first-seen date), never a row cap.
    // Deleted in small batches so a big clean-up doesn't flood the write-ahead log.
    for (let i = 0; i < 50; i++) {
      const gone = await this.deps.db.query(
        `delete from public.postings where id in (
           select id from public.postings
            where coalesce(posted_at, fetched_at) < now() - make_interval(days => $1)
              and id not in (select posting_id from public.documents where posting_id is not null)
            limit 1000)
         returning id, body_key`,
        [this.opts.maxAgeDays],
      );
      await releaseJobTexts(this.deps.db, gone.map((g) => (g as { body_key: string | null }).body_key)).catch(() => 0);
      if (gone.length < 1000) break;
    }
    await this.deps.db.query("delete from public.ingest_runs where created_at < now() - interval '14 days'");
    const [row] = await this.deps.db.query<{ n: number }>("select count(*)::int as n from public.postings");
    poolEvents.emit("change", { total: Number(row?.n ?? 0), inserted: 0, at: new Date().toISOString() } satisfies PoolChange);
  }
}
