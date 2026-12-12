/**
 * True when a provider says a free-tier *daily* quota is used up (e.g. Gemini's 1,000 embedding
 * requests/day). Retrying won't help until the quota resets, so callers degrade or pause instead.
 */
export function isDailyQuotaError(e: unknown): boolean {
  const m = e instanceof Error ? e.message : String(e);
  return /\b429\b|RESOURCE_EXHAUSTED|quota/i.test(m) && /per ?day|daily|quota exceeded|exceeded your current quota|RPD/i.test(m);
}

/** Milliseconds until shortly after the next UTC midnight (when daily quotas reset). */
export function msUntilQuotaReset(now = Date.now()): number {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 0, 5) - now;
}
