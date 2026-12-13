import type { z } from "zod";
import type { Db } from "../db/index.js";
import { AppError, RetryableError } from "../lib/errors.js";
import type { Logger } from "../lib/logger.js";
import { estimateTokens, sha256 } from "../lib/text.js";
import { addUsage, assertBudget, assertGlobalBudget } from "../services/limits.js";
import { estimateCostUsd } from "./pricing.js";
import { AllProvidersFailedError, describeFailure } from "./fallback.js";
import { ProviderError, type EmbeddingProvider, type EmbedTask, type LlmProvider, type StreamEvent, type Usage } from "./types.js";

/** Who is paying for a call. `subject` keys budgets (the user id). */
export type CallCtx = { userId: string | null; subject: string; requestId: string; budget: number };

type LogArgs = {
  ctx: CallCtx;
  purpose: string;
  model: string;
  usage: Usage;
  latencyMs: number;
  cacheHit: boolean;
  ok: boolean;
  error?: string;
};

export class LlmService {
  constructor(
    private readonly db: Db,
    readonly provider: LlmProvider,
    readonly embedder: EmbeddingProvider,
    private readonly opts: { cacheTtlHours: number; timeoutMs: number; globalDailyBudget?: number },
    private readonly log: Logger,
  ) {}

  private async checkBudget(ctx: CallCtx, estimate: number) {
    await assertBudget(this.db, ctx.subject, ctx.budget, estimate);
    if (this.opts.globalDailyBudget && !ctx.subject.startsWith("system:")) await assertGlobalBudget(this.db, this.opts.globalDailyBudget, estimate);
  }

  /** Every LLM call (including cache hits and failures) lands in llm_calls. */
  private async record(a: LogArgs) {
    const cost = a.cacheHit ? 0 : estimateCostUsd(a.model, a.usage.inputTokens, a.usage.outputTokens);
    await this.db.query(
      `insert into public.llm_calls
         (user_id, purpose, provider, model, input_tokens, output_tokens, cost_usd, latency_ms, cache_hit, ok, error, request_id)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [
        a.ctx.userId,
        a.purpose,
        a.purpose === "embed" ? this.embedder.name : this.provider.name,
        a.model,
        a.usage.inputTokens,
        a.usage.outputTokens,
        cost,
        Math.round(a.latencyMs),
        a.cacheHit,
        a.ok,
        a.error?.slice(0, 500) ?? null,
        a.ctx.requestId,
      ],
    );
    if (!a.cacheHit) await addUsage(this.db, a.ctx.subject, a.usage.inputTokens + a.usage.outputTokens);
    this.log.info(
      { requestId: a.ctx.requestId, purpose: a.purpose, model: a.model, ...a.usage, costUsd: cost, latencyMs: Math.round(a.latencyMs), cacheHit: a.cacheHit, ok: a.ok },
      "llm_call",
    );
  }

  private async cacheGet(key: string): Promise<unknown | undefined> {
    if (this.opts.cacheTtlHours === 0) return undefined;
    const rows = await this.db.query<{ response: unknown }>(
      "select response from public.llm_cache where key = $1 and expires_at > now()",
      [key],
    );
    return rows[0]?.response;
  }

  private async cachePut(key: string, model: string, response: unknown) {
    if (this.opts.cacheTtlHours === 0) return;
    await this.db.query(
      `insert into public.llm_cache (key, model, response, expires_at)
       values ($1, $2, $3, now() + make_interval(hours => $4))
       on conflict (key) do update set response = excluded.response, expires_at = excluded.expires_at, created_at = now()`,
      [key, model, JSON.stringify(response), this.opts.cacheTtlHours],
    );
  }

  private wrap(e: unknown): Error {
    if (e instanceof AppError) return e;
    if (e instanceof AllProvidersFailedError) {
      this.log.error({ attempts: e.attempts }, "llm_all_providers_failed");
      return e.retryable
        ? new RetryableError(e.message)
        : new AppError("UPSTREAM_ERROR", "AI_UNAVAILABLE", { attempts: e.attempts.map(({ provider, model, reason }) => ({ provider, model, reason })) });
    }
    if (e instanceof ProviderError) {
      this.log.error({ status: e.status, detail: e.message.slice(0, 500) }, "llm_provider_failed");
      return e.retryable
        ? new RetryableError(e.message)
        : new AppError("UPSTREAM_ERROR", "AI_UNAVAILABLE", { attempts: [{ provider: this.provider.name, model: this.provider.generationModel, reason: describeFailure(e) }] });
    }
    if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")) return new RetryableError("LLM call timed out");
    return new RetryableError(`LLM call failed: ${(e as Error).message}`);
  }

  /**
   * Structured JSON generation: cache → budget → provider → Zod validate (one repair retry) → log → cache.
   */
  async json<S extends z.ZodType>(args: {
    ctx: CallCtx;
    purpose: string;
    promptVersion: string;
    system: string;
    prompt: string;
    schema: S;
    jsonSchema: Record<string, unknown>;
    hint?: unknown;
  }): Promise<{ data: z.infer<S>; cached: boolean; model: string }> {
    const model = this.provider.generationModel;
    const key = sha256(JSON.stringify({ p: this.provider.name, model, v: args.promptVersion, s: args.system, u: args.prompt }));
    const t0 = performance.now();

    const hit = await this.cacheGet(key);
    if (hit !== undefined) {
      const parsed = args.schema.safeParse(hit);
      if (parsed.success) {
        await this.record({ ctx: args.ctx, purpose: args.purpose, model, usage: { inputTokens: 0, outputTokens: 0 }, latencyMs: performance.now() - t0, cacheHit: true, ok: true });
        return { data: parsed.data, cached: true, model };
      }
    }

    await this.checkBudget(args.ctx, estimateTokens(args.system + args.prompt) + 1500);

    let usage: Usage = { inputTokens: 0, outputTokens: 0 };
    let prompt = args.prompt;
    try {
      for (let attempt = 0; attempt < 2; attempt++) {
        const res = await this.provider.generateJson(
          { system: args.system, prompt, jsonSchema: args.jsonSchema, hint: args.hint },
          AbortSignal.timeout(this.opts.timeoutMs),
        );
        usage = { inputTokens: usage.inputTokens + res.usage.inputTokens, outputTokens: usage.outputTokens + res.usage.outputTokens };
        const served = (res as { model?: string }).model ?? model;
        let candidate: unknown;
        try {
          candidate = JSON.parse(res.text);
        } catch {
          candidate = undefined;
        }
        const parsed = args.schema.safeParse(candidate);
        if (parsed.success) {
          await this.record({ ctx: args.ctx, purpose: args.purpose, model: served, usage, latencyMs: performance.now() - t0, cacheHit: false, ok: true });
          await this.cachePut(key, served, parsed.data);
          return { data: parsed.data, cached: false, model: served };
        }
        const issues = parsed.error.issues.slice(0, 5).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
        prompt = `${args.prompt}\n\nYour previous output was invalid (${issues || "not JSON"}). Return only valid JSON matching the schema.`;
      }
      throw new RetryableError("LLM returned invalid structured output twice");
    } catch (e) {
      const err = this.wrap(e);
      await this.record({ ctx: args.ctx, purpose: args.purpose, model, usage, latencyMs: performance.now() - t0, cacheHit: false, ok: false, error: err.message });
      throw err;
    }
  }

  /** Streaming text generation. Yields deltas; records usage when the stream ends. */
  async *stream(args: { ctx: CallCtx; purpose: string; system: string; prompt: string; hint?: unknown }): AsyncIterable<string> {
    let model = this.provider.generationModel;
    await this.checkBudget(args.ctx, estimateTokens(args.system + args.prompt) + 800);
    const t0 = performance.now();
    let firstTokenMs: number | null = null;
    let usage: Usage | undefined;
    let text = "";
    try {
      for await (const ev of this.provider.stream({ system: args.system, prompt: args.prompt, hint: args.hint }, AbortSignal.timeout(this.opts.timeoutMs)) as AsyncIterable<
        StreamEvent & { servedBy?: { model: string } }
      >) {
        if (ev.servedBy) model = ev.servedBy.model;
        if (ev.delta) {
          firstTokenMs ??= performance.now() - t0;
          text += ev.delta;
          yield ev.delta;
        }
        if (ev.usage) usage = ev.usage;
      }
      usage ??= { inputTokens: estimateTokens(args.system + args.prompt), outputTokens: estimateTokens(text) };
      await this.record({ ctx: args.ctx, purpose: args.purpose, model, usage, latencyMs: performance.now() - t0, cacheHit: false, ok: true });
    } catch (e) {
      const err = this.wrap(e);
      await this.record({ ctx: args.ctx, purpose: args.purpose, model, usage: usage ?? { inputTokens: 0, outputTokens: 0 }, latencyMs: performance.now() - t0, cacheHit: false, ok: false, error: err.message });
      throw err;
    }
  }

  /** Embeddings with a per-text cache. */
  async embed(texts: string[], task: EmbedTask, ctx: CallCtx): Promise<number[][]> {
    const model = this.embedder.embeddingModel;
    const keys = texts.map((t) => sha256(JSON.stringify({ p: this.embedder.name, model, d: this.embedder.dim, task, t })));
    const out: (number[] | undefined)[] = await Promise.all(keys.map(async (k) => (await this.cacheGet(k)) as number[] | undefined));
    const missIdx = out.flatMap((v, i) => (v ? [] : [i]));
    const t0 = performance.now();
    if (missIdx.length === 0) {
      await this.record({ ctx, purpose: "embed", model, usage: { inputTokens: 0, outputTokens: 0 }, latencyMs: performance.now() - t0, cacheHit: true, ok: true });
      return out as number[][];
    }
    const missTexts = missIdx.map((i) => texts[i]!);
    await this.checkBudget(ctx, missTexts.reduce((s, t) => s + estimateTokens(t), 0));
    try {
      const { vectors, usage } = await this.embedder.embed(missTexts, task, AbortSignal.timeout(this.opts.timeoutMs));
      for (let j = 0; j < missIdx.length; j++) {
        out[missIdx[j]!] = vectors[j]!;
        await this.cachePut(keys[missIdx[j]!]!, model, vectors[j]);
      }
      await this.record({ ctx, purpose: "embed", model, usage, latencyMs: performance.now() - t0, cacheHit: false, ok: true });
      return out as number[][];
    } catch (e) {
      const err = this.wrap(e);
      await this.record({ ctx, purpose: "embed", model, usage: { inputTokens: 0, outputTokens: 0 }, latencyMs: performance.now() - t0, cacheHit: false, ok: false, error: err.message });
      throw err;
    }
  }
}
