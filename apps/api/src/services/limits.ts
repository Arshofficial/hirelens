import type { Queryable } from "../db/index.js";
import { AppError } from "../lib/errors.js";

/** Fixed-window per-minute counter stored in Postgres (no Redis). */
export async function hitRateLimit(db: Queryable, subject: string, bucket: string, limit: number): Promise<void> {
  const rows = await db.query<{ count: number }>(
    `insert into public.rate_limits (subject, bucket, window_start, count)
     values ($1, $2, date_trunc('minute', now()), 1)
     on conflict (subject, bucket, window_start) do update set count = public.rate_limits.count + 1
     returning count`,
    [subject, bucket],
  );
  const count = Number(rows[0]?.count ?? 0);
  if (count > limit) {
    throw new AppError("RATE_LIMITED", `Too many requests: limit is ${limit}/minute for ${bucket}`, {
      bucket,
      limit,
      retryAfterSeconds: 60 - new Date().getUTCSeconds(),
    });
  }
}

export async function tokensUsedToday(db: Queryable, subject: string): Promise<number> {
  const rows = await db.query<{ tokens: number }>(
    "select tokens from public.token_usage_daily where subject = $1 and day = (now() at time zone 'utc')::date",
    [subject],
  );
  return Number(rows[0]?.tokens ?? 0);
}

export async function assertBudget(db: Queryable, subject: string, budget: number, estimate: number): Promise<void> {
  const used = await tokensUsedToday(db, subject);
  if (used + estimate > budget) {
    throw new AppError("BUDGET_EXCEEDED", "Daily token budget reached. It resets at 00:00 UTC.", { used, budget });
  }
}

export async function addUsage(db: Queryable, subject: string, tokens: number): Promise<void> {
  if (tokens <= 0) return;
  await db.query(
    `insert into public.token_usage_daily (subject, day, tokens) values ($1, (now() at time zone 'utc')::date, $2)
     on conflict (subject, day) do update set tokens = public.token_usage_daily.tokens + excluded.tokens`,
    [subject, tokens],
  );
}

/**
 * Whole-service daily cap for user-driven AI calls. Per-user budgets alone don't stop many accounts together
 * from using up the shared free-tier quota for everyone. System work (pool embeddings) has its own cap.
 */
export async function assertGlobalBudget(db: Queryable, budget: number, estimate: number): Promise<void> {
  const rows = await db.query<{ tokens: number }>(
    "select coalesce(sum(tokens), 0)::bigint as tokens from public.token_usage_daily where day = (now() at time zone 'utc')::date and subject not like 'system:%'",
  );
  const used = Number(rows[0]?.tokens ?? 0);
  if (used + estimate > budget) {
    throw new AppError("BUDGET_EXCEEDED", "Hirelens AI has reached today's AI capacity. It resets at 05:30 IST (00:00 UTC).", { used, budget, scope: "global" });
  }
}
