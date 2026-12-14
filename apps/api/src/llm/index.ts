import type { Env } from "../env.js";
import { GeminiProvider } from "./gemini.js";
import { MockProvider } from "./mock.js";
import { OpenAICompatProvider } from "./openaiCompat.js";
import type { EmbeddingProvider, LlmProvider } from "./types.js";
import type { Logger } from "../lib/logger.js";
import { FallbackProvider } from "./fallback.js";

function need(v: string | undefined, name: string): string {
  if (!v) throw new Error(`${name} is required for the selected LLM provider`);
  return v;
}

/** Build one generation provider from "name[:model]". Returns null if its key is missing. */
function build(env: Env, spec: string): LlmProvider | null {
  const [name, ...rest] = spec.trim().split(":");
  const model = rest.join(":") || undefined;
  const dim = env.EMBEDDING_DIM;
  switch (name) {
    case "gemini":
      return env.GEMINI_API_KEY ? new GeminiProvider(env.GEMINI_API_KEY, model ?? env.GEMINI_GENERATION_MODEL, env.GEMINI_EMBEDDING_MODEL, dim) : null;
    case "groq":
      return env.GROQ_API_KEY ? new OpenAICompatProvider("groq", env.GROQ_API_KEY, "https://api.groq.com/openai/v1", model ?? env.GROQ_GENERATION_MODEL, "", dim) : null;
    case "openrouter":
      return env.OPENROUTER_API_KEY ? new OpenAICompatProvider("openrouter", env.OPENROUTER_API_KEY, "https://openrouter.ai/api/v1", model ?? env.OPENROUTER_MODEL, "", dim) : null;
    case "openai":
      return env.OPENAI_API_KEY ? new OpenAICompatProvider("openai", env.OPENAI_API_KEY, env.OPENAI_BASE_URL, model ?? env.OPENAI_GENERATION_MODEL, env.OPENAI_EMBEDDING_MODEL, dim) : null;
    case "mock":
      return new MockProvider(dim);
    default:
      return null;
  }
}

/**
 * Provider adapter: primary from LLM_PROVIDER, then the LLM_FALLBACKS chain. Swap anything via env vars.
 * Embeddings never fall back to a different model: vectors from different models can't be compared.
 */
export function createProviders(env: Env, log?: Logger): { provider: LlmProvider; embedder: EmbeddingProvider } {
  const dim = env.EMBEDDING_DIM;
  const gemini = () => new GeminiProvider(need(env.GEMINI_API_KEY, "GEMINI_API_KEY"), env.GEMINI_GENERATION_MODEL, env.GEMINI_EMBEDDING_MODEL, dim);
  const openai = () =>
    new OpenAICompatProvider("openai", need(env.OPENAI_API_KEY, "OPENAI_API_KEY"), env.OPENAI_BASE_URL, env.OPENAI_GENERATION_MODEL, env.OPENAI_EMBEDDING_MODEL, dim);

  const primary = build(env, env.LLM_PROVIDER);
  if (!primary) need(undefined, `${env.LLM_PROVIDER.toUpperCase()}_API_KEY`);

  let provider: LlmProvider = primary!;
  if (env.LLM_PROVIDER !== "mock" && log) {
    const specs =
      env.LLM_FALLBACKS === "auto"
        ? [`gemini:${env.GEMINI_FALLBACK_MODEL}`, "groq", "openrouter", "openai"]
        : env.LLM_FALLBACKS === "none"
          ? []
          : env.LLM_FALLBACKS.split(",");
    const chain = [primary!];
    for (const spec of specs) {
      const p = build(env, spec);
      if (p && !chain.some((c) => c.name === p.name && c.generationModel === p.generationModel)) chain.push(p);
    }
    if (chain.length > 1) {
      provider = new FallbackProvider(chain, log, env.LLM_ATTEMPT_MS);
      log.info({ chain: chain.map((c) => `${c.name}/${c.generationModel}`) }, "llm_fallback_chain");
    }
  }

  const embedKind = env.EMBEDDING_PROVIDER ?? (["groq", "openrouter"].includes(env.LLM_PROVIDER) ? "gemini" : env.LLM_PROVIDER);
  const embedder: EmbeddingProvider =
    embedKind === "gemini" ? (primary instanceof GeminiProvider ? primary : gemini()) : embedKind === "openai" ? openai() : new MockProvider(dim);

  return { provider, embedder };
}
