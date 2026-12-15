import type { Queryable } from "../db/index.js";
import { bodyHash, putJobTexts, summarize } from "./jobtext.js";
import { detectSkills } from "./suggest.js";

const COLS = "job_code, source, external_id, title, company, location, remote, country, url, description, tags, posted_at, fetched_at";

/**
 * Copy job postings from one Hirelens AI database to another (e.g. a recovered old project into a new one).
 * Only postings within `maxAgeDays` are copied; the same Job IDs are kept; existing postings are left as they are.
 * Vectors are copied too (text form works for vector → halfvec). Batched to keep the target's write log small.
 */
export async function transferPostings(
  from: Queryable,
  to: Queryable,
  opts: { maxAgeDays: number; batch?: number; onProgress?: (copied: number, scanned: number) => void },
): Promise<{ scanned: number; copied: number }> {
  const batch = opts.batch ?? 500;
  let after = "00000000-0000-0000-0000-000000000000";
  let scanned = 0;
  let copied = 0;
  for (;;) {
    const rows = await from.query<Record<string, unknown> & { id: string; embedding: string | null; embedding_model: string | null }>(
      `select id, ${COLS}, embedding::text as embedding, embedding_model from public.postings
        where id > $1 and coalesce(posted_at, fetched_at) >= now() - make_interval(days => $2)
        order by id limit $3`,
      [after, opts.maxAgeDays, batch],
    );
    if (!rows.length) break;
    scanned += rows.length;
    after = rows[rows.length - 1]!.id;
    // Same layout as fresh ingestion: full texts to file storage in one chunk per batch, summary + skills in the row.
    const existing = new Set(
      (await to.query<{ job_code: string }>("select job_code from public.postings where job_code = any($1::text[])", [rows.map((r) => r.job_code)])).map((r) => r.job_code),
    );
    const todo = rows.filter((r) => !existing.has(String(r.job_code)));
    const keys = await putJobTexts(todo.map((r) => ({ code: String(r.job_code), text: String(r.description ?? "") })));
    for (const r of todo) {
      const full = String(r.description ?? "");
      const skills = detectSkills(`${String(r.title)}\n${(r.tags as string[]).join(" ")}\n${full}`).slice(0, 40);
      const ins = await to.query(
        `insert into public.postings (${COLS}, embedding, embedding_model, skills, body_key, body_hash)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::halfvec,$15,$16,$17,$18)
         on conflict do nothing returning id`,
        [r.job_code, r.source, r.external_id, r.title, r.company, r.location, r.remote, r.country, r.url, summarize(full), r.tags, r.posted_at, r.fetched_at, r.embedding, r.embedding_model, skills, keys.get(String(r.job_code)) ?? null, bodyHash(full)],
      );
      copied += ins.length;
    }
    opts.onProgress?.(copied, scanned);
  }
  return { scanned, copied };
}
