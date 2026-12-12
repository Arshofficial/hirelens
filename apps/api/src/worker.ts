import { randomUUID } from "node:crypto";
import type { Deps } from "./deps.js";
import { AppError, NotReadyError, RetryableError } from "./lib/errors.js";
import { markDocumentFailed, runIngest } from "./services/ingest.js";
import { runMatch } from "./services/match.js";
import { claimNext, complete, fail, requeueStale, type JobRow } from "./services/queue.js";

/**
 * In-process worker. Render's free tier gives one service, so the API and the worker share a
 * process: it polls the jobs table, and `kick()` wakes it right after an enqueue.
 */
export class Worker {
  readonly id = `worker-${randomUUID().slice(0, 8)}`;
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private stopped = true;
  private lastStaleCheck = 0;

  constructor(private readonly deps: Deps) {}

  start() {
    this.stopped = false;
    this.schedule(0);
    this.deps.log.info({ workerId: this.id }, "worker_started");
  }

  async stop() {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    while (this.running) await new Promise((r) => setTimeout(r, 50));
  }

  kick() {
    if (!this.stopped && !this.running) this.schedule(0);
  }

  private schedule(ms: number) {
    if (this.stopped) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.tick(), ms);
  }

  private async tick() {
    if (this.running) return;
    this.running = true;
    let worked = false;
    try {
      if (Date.now() - this.lastStaleCheck > 60_000) {
        this.lastStaleCheck = Date.now();
        const n = await requeueStale(this.deps.db);
        if (n) this.deps.log.warn({ count: n }, "requeued_stale_jobs");
      }
      worked = await this.runOnce();
    } catch (e) {
      this.deps.log.error({ err: e }, "worker_tick_failed");
    } finally {
      this.running = false;
      this.schedule(worked ? 0 : this.deps.env.WORKER_POLL_MS);
    }
  }

  /** Claim and process one job. Returns false when the queue is empty. Exposed for tests. */
  async runOnce(): Promise<boolean> {
    const job = await claimNext(this.deps.db, this.id);
    if (!job) return false;
    await this.process(job);
    return true;
  }

  private async process(job: JobRow) {
    const { deps } = this;
    const log = deps.log.child({ jobId: job.id, type: job.type, attempt: job.attempts });
    const ctx = { userId: job.user_id, subject: job.user_id, requestId: `job:${job.id}`, budget: deps.env.DAILY_TOKEN_BUDGET };
    const t0 = performance.now();
    try {
      const result = job.type === "ingest" ? await runIngest(deps, job, ctx) : await runMatch(deps, job, ctx);
      await complete(deps.db, job.id, result);
      log.info({ ms: Math.round(performance.now() - t0) }, "job_succeeded");
    } catch (e) {
      const retryable = e instanceof RetryableError || !(e instanceof AppError);
      let message = e instanceof Error ? e.message : String(e);
      // Keep which providers were tried (and why they failed) so the UI can explain it.
      const attempts = e instanceof AppError ? (e.details as { attempts?: { provider: string; model: string; reason: string }[] } | undefined)?.attempts : undefined;
      if (attempts?.length) message = `All AI providers failed: ${attempts.map((a) => `${a.provider}/${a.model} (${a.reason})`).join("; ")}`;
      // Waiting on another job (e.g. JD ingestion): re-check in 1s without using up a retry,
      // but give up after 2 minutes so a stuck dependency can't loop forever.
      if (e instanceof NotReadyError) {
        const [requeued] = await deps.db.query(
          `update public.jobs set status = 'queued', attempts = attempts - 1, run_at = now() + interval '1 second',
                  last_error = $2, locked_at = null, locked_by = null, updated_at = now()
            where id = $1 and created_at > now() - interval '2 minutes' returning id`,
          [job.id, message],
        );
        if (requeued) {
          log.info({ err: message }, "job_waiting_on_dependency");
          return;
        }
      }
      const outcome = await fail(deps.db, job, message, { retryable, baseMs: deps.env.JOB_BACKOFF_BASE_MS });
      log[outcome === "queued" ? "warn" : "error"]({ err: message, outcome }, "job_failed");
      if (outcome !== "queued" && job.type === "ingest") {
        await markDocumentFailed(deps, String(job.payload.documentId), e instanceof AppError ? message : `Processing failed after retries: ${message.slice(0, 200)}`);
      }
    }
  }
}
