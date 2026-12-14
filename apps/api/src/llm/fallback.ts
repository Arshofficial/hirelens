import type { Logger } from "../lib/logger.js";
import { ProviderError, type JsonRequest, type LlmProvider, type StreamEvent, type StreamRequest, type Usage } from "./types.js";

/** Short, user-safe reason for a provider failure (full detail stays in logs and llm_calls). */
export function describeFailure(e: unknown): string {
  if (e instanceof ProviderError) {
    if (/API_KEY_INVALID|API key not valid|invalid api key/i.test(e.message)) return "API key invalid or not permitted";
    if (e.status === 401 || e.status === 403) return "API key invalid or not permitted";
    if (e.status === 404) return "model not found";
    if (e.status === 429) return "rate limit or quota reached";
    if (e.status >= 500) return "provider is temporarily down";
    if (e.status === 400) return "request rejected";
    return `HTTP ${e.status}`;
  }
  if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")) return "timed out";
  return "network error";
}

export class AllProvidersFailedError extends Error {
  constructor(
    readonly attempts: { provider: string; model: string; reason: string; detail: string }[],
    readonly retryable: boolean,
  ) {
    super(`All AI providers failed: ${attempts.map((a) => `${a.provider}/${a.model} (${a.reason})`).join("; ")}`);
    this.name = "AllProvidersFailedError";
  }
}

/**
 * Tries each provider in order. A failure (bad key, missing model, quota, outage, timeout) moves on
 * to the next one. Every attempt is reported to `onAttempt` so cost/latency logging stays per model.
 * Streaming falls back only before the first token is sent (afterwards the user already sees text).
 */
export class FallbackProvider implements LlmProvider {
  readonly name: string;
  readonly generationModel: string;
  /** Model that served the most recent successful call (for logging/cost). */
  lastServedBy: { provider: string; model: string } | null = null;

  constructor(
    private readonly chain: LlmProvider[],
    private readonly log: Logger,
    /** Longest one provider may take before the next one gets a turn (the caller's own deadline still applies). */
    private readonly attemptMs = 0,
  ) {
    if (!chain.length) throw new Error("FallbackProvider needs at least one provider");
    this.name = chain[0]!.name;
    this.generationModel = chain[0]!.generationModel;
  }

  get providers() {
    return this.chain;
  }

  private note(p: LlmProvider, e: unknown, attempts: AllProvidersFailedError["attempts"]) {
    const reason = describeFailure(e);
    const detail = (e as Error).message?.slice(0, 300) ?? String(e);
    attempts.push({ provider: p.name, model: p.generationModel, reason, detail });
    this.log.warn({ provider: p.name, model: p.generationModel, reason, detail }, "llm_provider_failed_trying_next");
  }

  async generateJson(req: JsonRequest, signal: AbortSignal): Promise<{ text: string; usage: Usage; provider: string; model: string }> {
    const attempts: AllProvidersFailedError["attempts"] = [];
    for (const [i, p] of this.chain.entries()) {
      // A slow model shouldn't use up the whole deadline: cap each try so a backup model still gets one.
      const last = i === this.chain.length - 1;
      const attempt = this.attemptMs > 0 && !last ? AbortSignal.any([signal, AbortSignal.timeout(this.attemptMs)]) : signal;
      try {
        const res = await p.generateJson(req, attempt);
        this.lastServedBy = { provider: p.name, model: p.generationModel };
        return { ...res, provider: p.name, model: p.generationModel };
      } catch (e) {
        if (signal.aborted) throw e;
        this.note(p, e, attempts);
      }
    }
    throw new AllProvidersFailedError(attempts, attempts.some((a) => /rate limit|temporarily|timed out|network/.test(a.reason)));
  }

  async *stream(req: StreamRequest, signal: AbortSignal): AsyncIterable<StreamEvent & { servedBy?: { provider: string; model: string } }> {
    const attempts: AllProvidersFailedError["attempts"] = [];
    for (const p of this.chain) {
      let started = false;
      try {
        for await (const ev of p.stream(req, signal)) {
          if (!started) {
            started = true;
            this.lastServedBy = { provider: p.name, model: p.generationModel };
            yield { servedBy: this.lastServedBy };
          }
          yield ev;
        }
        return;
      } catch (e) {
        if (started || signal.aborted) throw e;
        this.note(p, e, attempts);
      }
    }
    throw new AllProvidersFailedError(attempts, attempts.some((a) => /rate limit|temporarily|timed out|network/.test(a.reason)));
  }
}
