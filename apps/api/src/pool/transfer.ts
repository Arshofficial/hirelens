import type { Queryable } from "../db/index.js";
import { bodyHash, putJobText, summarize } from "./jobtext.js";
import { detectSkills } from "./suggest.js";

const COLS = "job_code, source, external_id, title, company, location, remote, country, url, description, tags, posted_at, fetched_at";

/**
 * Copy job postings from one HireLens database to another (e.g. a recovered old project into a new one).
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
    for (const r of rows) {
      // Same layout as fresh ingestion: full text to file storage, summary + skills in the row.
      const full = String(r.description ?? "");
      const exists = await to.query("select 1 from public.postings where source = $1 and external_id = $2", [r.source, r.external_id]);
      if (exists.length) continue;
      const key = await putJobText(String(r.job_code), full);
      const skills = detectSkills(`${String(r.title)}\n${(r.tags as string[]).join(" ")}\n${full}`).slice(0, 40);
      const ins = await to.query(
        `insert into public.postings (${COLS}, embedding, embedding_model, skills, body_key, body_hash)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::halfvec,$15,$16,$17,$18)
         on conflict do nothing returning id`,
        [r.job_code, r.source, r.external_id, r.title, r.company, r.location, r.remote, r.country, r.url, summarize(full), r.tags, r.posted_at, r.fetched_at, r.embedding, r.embedding_model, skills, key, bodyHash(full)],
      );
      copied += ins.length;
    }
    opts.onProgress?.(copied, scanned);
  }
  return { scanned, copied };
}
