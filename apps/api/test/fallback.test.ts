import { describe, expect, it } from "vitest";
import { createLogger } from "../src/lib/logger.js";
import { AllProvidersFailedError, FallbackProvider, describeFailure } from "../src/llm/fallback.js";
import { ProviderError, type LlmProvider } from "../src/llm/types.js";

const log = createLogger("silent");
const ok = (name: string, model: string): LlmProvider => ({
  name,
  generationModel: model,
  generateJson: async () => ({ text: '{"ok":true}', usage: { inputTokens: 1, outputTokens: 1 } }),
  async *stream() {
    yield { delta: `hi from ${model}` };
  },
});
const failing = (name: string, model: string, status: number, msg = "boom"): LlmProvider => ({
  name,
  generationModel: model,
  generateJson: async () => {
    throw new ProviderError(`${name} HTTP ${status}: ${msg}`, status, status === 429 || status >= 500);
  },
  // eslint-disable-next-line require-yield
  async *stream() {
    throw new ProviderError(`${name} HTTP ${status}: ${msg}`, status, false);
  },
});

describe("LLM fallback chain", () => {
  it("gives the backup model a turn when the first one hangs past its share of the deadline", async () => {
    const hanging: LlmProvider = {
      name: "gemini",
      generationModel: "test-slow",
      generateJson: (_req, signal) => new Promise((_, reject) => signal.addEventListener("abort", () => reject(new Error("timed out")))),
      // eslint-disable-next-line require-yield
      async *stream() {
        throw new Error("unused");
      },
    };
    const fp = new FallbackProvider([hanging, ok("gemini", "test-lite")], log, 50);
    const res = await fp.generateJson({ system: "", prompt: "", jsonSchema: {} }, AbortSignal.timeout(2000));
    expect(res.model).toBe("test-lite");
  });

  it("moves to the next provider when one fails and reports who served", async () => {
    const fp = new FallbackProvider([failing("gemini", "gemini-2.5-flash", 404), ok("groq", "llama-3.3-70b")], log);
    const res = await fp.generateJson({ system: "", prompt: "", jsonSchema: {} }, AbortSignal.timeout(1000));
    expect(res.model).toBe("llama-3.3-70b");
    expect(fp.lastServedBy).toEqual({ provider: "groq", model: "llama-3.3-70b" });
  });

  it("explains every failure when all providers fail", async () => {
    const fp = new FallbackProvider([failing("gemini", "a", 400, "API_KEY_INVALID"), failing("groq", "b", 503)], log);
    const err = await fp.generateJson({ system: "", prompt: "", jsonSchema: {} }, AbortSignal.timeout(1000)).catch((e) => e);
    expect(err).toBeInstanceOf(AllProvidersFailedError);
    expect(err.attempts.map((a: { reason: string }) => a.reason)).toEqual(["API key invalid or not permitted", "provider is temporarily down"]);
    expect(err.retryable).toBe(true);
  });

  it("falls back for streams only before the first token", async () => {
    const fp = new FallbackProvider([failing("gemini", "a", 500), ok("groq", "b")], log);
    let text = "";
    for await (const ev of fp.stream({ system: "", prompt: "" }, AbortSignal.timeout(1000))) if (ev.delta) text += ev.delta;
    expect(text).toBe("hi from b");
  });

  it("maps provider errors to plain reasons", () => {
    expect(describeFailure(new ProviderError("x", 404, false))).toBe("model not found");
    expect(describeFailure(new ProviderError("x", 429, true))).toBe("rate limit or quota reached");
  });
});
