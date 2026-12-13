/**
 * True when a provider says a free-tier *daily* quota is used up (e.g. Gemini's 1,000 embedding
 * requests/day). Retrying won't help until the quota resets, so callers degrade or pause instead.
 */
export function isDailyQuotaError(e: unknown): boolean {
  const m = e instanceof Error ? e.message : String(e);
  return /\b429\b|RESOURCE_EXHAUSTED|quota/i.test(m) && /per ?day|daily|quota exceeded|exceeded your current quota|RPD/i.test(m);
}

/** Calendar date (YYYY-MM-DD) in Pacific time: Google's free-tier daily quotas reset at midnight Pacific. */
export function quotaDay(now = Date.now()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(now));
}

/** Milliseconds until shortly after the next midnight Pacific (13:30 IST / 12:30 IST in summer), when daily quotas reset. */
export function msUntilQuotaReset(now = Date.now()): number {
  const today = quotaDay(now);
  // Step forward in 15-minute increments until the Pacific date changes (handles DST without a tz library).
  let t = now - (now % (15 * 60_000));
  while (quotaDay(t) === today) t += 15 * 60_000;
  // t is within 15 minutes after midnight Pacific; walk back to the exact minute.
  while (quotaDay(t - 60_000) !== today) t -= 60_000;
  return t + 5 * 60_000 - now;
}
