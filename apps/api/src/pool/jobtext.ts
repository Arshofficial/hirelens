import { createHash } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";
import type { Storage } from "../services/storage.js";

/**
 * Full job descriptions live outside the database, gzip-compressed, one small file per posting.
 * The database keeps a short summary, the detected skills and the search index, so the free
 * database disk holds many more postings. Any Storage works (Supabase Storage now; an
 * S3-compatible bucket later is a config change).
 */
export const SUMMARY_CHARS = 1500;

let store: Storage | null = null;
export function setJobTextStore(s: Storage | null) {
  store = s;
}
export function jobTextEnabled() {
  return store !== null;
}

export const bodyHash = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 16);
export const bodyKey = (jobCode: string, hash: string) => `pool/${jobCode}-${hash}.txt.gz`;
export const summarize = (text: string) => (text.length <= SUMMARY_CHARS ? text : text.slice(0, SUMMARY_CHARS));

/** Save a full description; returns its key, or null if it fits in the summary or there's no store. */
export async function putJobText(jobCode: string, text: string): Promise<string | null> {
  if (!store || text.length <= SUMMARY_CHARS) return null;
  const key = bodyKey(jobCode, bodyHash(text));
  await store.put(key, gzipSync(Buffer.from(text, "utf8"), { level: 9 }), "application/gzip");
  return key;
}

/** Full description for a posting: from the store when it was moved there, else the summary itself. */
export async function getJobText(key: string | null | undefined, summary: string): Promise<string> {
  if (!key || !store) return summary;
  try {
    return gunzipSync(Buffer.from(await store.get(key))).toString("utf8");
  } catch {
    return summary; // file missing or store down: the summary still describes the job
  }
}

export async function removeJobTexts(keys: string[]): Promise<void> {
  if (!store) return;
  for (const k of keys) await store.remove(k).catch(() => undefined);
}
