import { createHash, randomUUID } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";
import type { Queryable } from "../db/index.js";
import type { Storage } from "../services/storage.js";

/**
 * Full job descriptions live outside the database: many postings per gzip "chunk" file, so a refresh
 * is one upload, not hundreds. The row keeps a summary, the detected skills and the search index.
 *
 * Stores are tried in order (e.g. Terabox first, Supabase Storage as fallback). A posting's body_key
 * records which store holds its chunk: "<store>:<chunk path>#<job code>".
 */
export const SUMMARY_CHARS = 1500;
const CHUNK_MAX_BYTES = 3 * 1024 * 1024; // stays under Terabox's single-block upload size

type Named = { name: string; store: Storage };
let stores: Named[] = [];
let onFail: ((store: string, err: Error) => void) | null = null;

export function setJobTextStores(list: Named[], failed?: (store: string, err: Error) => void) {
  stores = list;
  onFail = failed ?? null;
  cache.clear();
}
/** Single store (tests and scripts). */
export function setJobTextStore(s: Storage | null) {
  setJobTextStores(s ? [{ name: "fs", store: s }] : []);
}
export const jobTextEnabled = () => stores.length > 0;

export const bodyHash = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 16);
export const summarize = (text: string) => (text.length <= SUMMARY_CHARS ? text : text.slice(0, SUMMARY_CHARS));

/** "<store>:<path>" of a body key (the chunk file), or null. */
export function chunkOf(key: string): string | null {
  const i = key.lastIndexOf("#");
  return i > 0 ? key.slice(0, i) : null;
}

/**
 * Save full texts that don't fit the summary. Returns job code → body key (absent = summary is complete,
 * or no store accepted the upload; the next refresh tries again).
 */
export async function putJobTexts(items: { code: string; text: string }[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const long = items.filter((i) => i.text.length > SUMMARY_CHARS);
  if (!long.length || !stores.length) return out;
  // Group into chunks under the size limit (compressed size is far smaller; raw size is a safe bound).
  const groups: { code: string; text: string }[][] = [];
  let cur: { code: string; text: string }[] = [];
  let size = 0;
  for (const it of long) {
    if (cur.length && size + it.text.length > CHUNK_MAX_BYTES * 3) {
      groups.push(cur);
      cur = [];
      size = 0;
    }
    cur.push(it);
    size += it.text.length;
  }
  if (cur.length) groups.push(cur);

  for (const g of groups) {
    const path = `pool/${new Date().toISOString().slice(0, 10)}/${randomUUID()}.json.gz`;
    const body = gzipSync(Buffer.from(JSON.stringify(Object.fromEntries(g.map((x) => [x.code, x.text]))), "utf8"), { level: 9 });
    for (const { name, store } of stores) {
      try {
        await store.put(path, body, "application/gzip");
        for (const x of g) out.set(x.code, `${name}:${path}#${x.code}`);
        cache.set(`${name}:${path}`, Object.fromEntries(g.map((x) => [x.code, x.text])));
        break;
      } catch (e) {
        onFail?.(name, e as Error);
      }
    }
  }
  return out;
}

// Recently read chunks, so a page of results or repeat views don't download the same file again.
const cache = new Map<string, Record<string, string>>();
const CACHE_MAX = 40;

async function loadChunk(chunk: string): Promise<Record<string, string>> {
  const hit = cache.get(chunk);
  if (hit) {
    cache.delete(chunk);
    cache.set(chunk, hit);
    return hit;
  }
  const sep = chunk.indexOf(":");
  const named = stores.find((s) => s.name === chunk.slice(0, sep));
  if (!named) throw new Error("store not configured");
  const data = JSON.parse(gunzipSync(Buffer.from(await named.store.get(chunk.slice(sep + 1)))).toString("utf8")) as Record<string, string>;
  cache.set(chunk, data);
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!);
  return data;
}

/** Full description for a posting; the summary when it was never moved out or the store can't be reached. */
export async function getJobText(key: string | null | undefined, summary: string): Promise<string> {
  const chunk = key ? chunkOf(key) : null;
  if (!key || !chunk) return summary;
  try {
    return (await loadChunk(chunk))[key.slice(chunk.length + 1)] ?? summary;
  } catch (e) {
    onFail?.(chunk.slice(0, chunk.indexOf(":")), e as Error);
    return summary;
  }
}

/** Delete chunk files no posting points to any more (after pruning or text changes). */
export async function releaseJobTexts(q: Queryable, keys: (string | null | undefined)[]): Promise<number> {
  const chunks = [...new Set(keys.map((k) => (k ? chunkOf(k) : null)).filter((c): c is string => !!c))];
  if (!chunks.length || !stores.length) return 0;
  const used = new Set(
    (
      await q.query<{ c: string }>("select distinct split_part(body_key, '#', 1) as c from public.postings where split_part(body_key, '#', 1) = any($1::text[])", [chunks])
    ).map((r) => r.c),
  );
  let removed = 0;
  for (const c of chunks) {
    if (used.has(c)) continue;
    const sep = c.indexOf(":");
    const named = stores.find((s) => s.name === c.slice(0, sep));
    if (!named) continue;
    await named.store.remove(c.slice(sep + 1)).then(
      () => removed++,
      () => undefined,
    );
    cache.delete(c);
  }
  return removed;
}
