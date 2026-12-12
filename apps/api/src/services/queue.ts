import type { Queryable } from "../db/index.js";

export type JobType = "ingest" | "match";
export type JobRow = {
  id: string;
  user_id: string;
  type: JobType;
  payload: Record<string, unknown>;
  status: "queued" | "running" | "succeeded" | "failed" | "dead";
  attempts: number;
  max_attempts: number;
  last_error: string | null;
  result: Record<string, unknown> | null;
  idempotency_key: string;
};

/**
 * Enqueue with an idempotency key: the same key returns the existing job instead of
 * creating a duplicate (double-clicks, client retries, re-uploads of the same file).
 */
export async function enqueue(
  db: Queryable,
  job: { userId: string; type: JobType; payload: Record<string, unknown>; idempotencyKey: string; maxAttempts?: number },
): Promise<{ job: JobRow; created: boolean }> {
  const inserted = await db.query<JobRow>(
    `insert into public.jobs (user_id, type, payload, idempotency_key, max_attempts)
     values ($1, $2, $3, $4, $5)
     on conflict (idempotency_key) do nothing
     returning *`,
    [job.userId, job.type, JSON.stringify(job.payload), job.idempotencyKey, job.maxAttempts ?? 5],
  );
  if (inserted[0]) return { job: inserted[0], created: true };
  const existing = await db.query<JobRow>("select * from public.jobs where idempotency_key = $1", [job.idempotencyKey]);
  return { job: existing[0]!, created: false };
}

/** Claim one due job. SKIP LOCKED lets several workers poll the same table safely. */
export async function claimNext(db: Queryable, workerId: string): Promise<JobRow | null> {
  const rows = await db.query<JobRow>(
    `update public.jobs j
        set status = 'running', locked_at = now(), locked_by = $1, attempts = j.attempts + 1, updated_at = now()
      where j.id = (
        select id from public.jobs
         where status = 'queued' and run_at <= now()
         order by run_at
         for update skip locked
         limit 1)
      returning j.*`,
    [workerId],
  );
  return rows[0] ?? null;
}

export async function complete(db: Queryable, id: string, result: Record<string, unknown>): Promise<void> {
  await db.query(
    "update public.jobs set status = 'succeeded', result = $2, locked_at = null, locked_by = null, last_error = null, updated_at = now() where id = $1",
    [id, JSON.stringify(result)],
  );
}

/** Exponential backoff with full jitter: base × 2^(attempt-1), jittered to [50%, 100%]. */
export function backoffMs(attempt: number, baseMs: number, rand: () => number = Math.random): number {
  const cap = baseMs * 2 ** Math.max(0, attempt - 1);
  return Math.round(cap * (0.5 + rand() * 0.5));
}

/**
 * Record a failure. Retryable failures go back to `queued` with backoff until
 * max_attempts, then to `dead` (dead-letter). Permanent failures go to `failed` at once.
 */
export async function fail(
  db: Queryable,
  job: Pick<JobRow, "id" | "attempts" | "max_attempts">,
  error: string,
  opts: { retryable: boolean; baseMs: number },
): Promise<"queued" | "failed" | "dead"> {
  const msg = error.slice(0, 1000);
  if (!opts.retryable) {
    await db.query("update public.jobs set status = 'failed', last_error = $2, locked_at = null, locked_by = null, updated_at = now() where id = $1", [job.id, msg]);
    return "failed";
  }
  if (job.attempts >= job.max_attempts) {
    await db.query("update public.jobs set status = 'dead', last_error = $2, locked_at = null, locked_by = null, updated_at = now() where id = $1", [job.id, msg]);
    return "dead";
  }
  const delay = backoffMs(job.attempts, opts.baseMs);
  await db.query(
    `update public.jobs set status = 'queued', last_error = $2, locked_at = null, locked_by = null,
            run_at = now() + make_interval(secs => $3::double precision / 1000), updated_at = now()
      where id = $1`,
    [job.id, msg, delay],
  );
  return "queued";
}

/** Re-queue jobs whose worker died mid-run (Render free instances get recycled). */
export async function requeueStale(db: Queryable, staleSeconds = 300): Promise<number> {
  const rows = await db.query(
    `update public.jobs set status = 'queued', locked_at = null, locked_by = null, updated_at = now()
      where status = 'running' and locked_at < now() - make_interval(secs => $1)
      returning id`,
    [staleSeconds],
  );
  return rows.length;
}
