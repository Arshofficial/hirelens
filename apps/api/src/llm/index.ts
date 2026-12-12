import type { Env } from "../env.js";
import { GeminiProvider } from "./gemini.js";
import { MockProvider } from "./mock.js";
import { OpenAICompatProvider } from "./openaiCompat.js";
import type { EmbeddingProvider, LlmProvider } from "./types.js";

function need(v: string | undefined, name: string): string {
  if (!v) throw new Error(`${name} is required for the selected LLM provider`);
  return v;
}

/** Provider adapter: swap Gemini / OpenAI / Groq / mock through env vars only. */
export function createProviders(env: Env): { provider: LlmProvider; embedder: EmbeddingProvider } {
  const dim = env.EMBEDDING_DIM;
  const gemini = () => new GeminiProvider(need(env.GEMINI_API_KEY, "GEMINI_API_KEY"), env.GEMINI_GENERATION_MODEL, env.GEMINI_EMBEDDING_MODEL, dim);
  const openai = () =>
    new OpenAICompatProvider("openai", need(env.OPENAI_API_KEY, "OPENAI_API_KEY"), env.OPENAI_BASE_URL, env.OPENAI_GENERATION_MODEL, env.OPENAI_EMBEDDING_MODEL, dim);

  let provider: LlmProvider;
  switch (env.LLM_PROVIDER) {
    case "gemini":
      provider = gemini();
      break;
    case "openai":
      provider = openai();
      break;
    case "groq":
      provider = new OpenAICompatProvider("groq", need(env.GROQ_API_KEY, "GROQ_API_KEY"), "https://api.groq.com/openai/v1", env.GROQ_GENERATION_MODEL, "", dim);
      break;
    case "mock":
      provider = new MockProvider(dim);
      break;
  }

  const embedKind = env.EMBEDDING_PROVIDER ?? (env.LLM_PROVIDER === "groq" ? "gemini" : env.LLM_PROVIDER);
  const embedder: EmbeddingProvider =
    embedKind === "gemini" ? (provider instanceof GeminiProvider ? provider : gemini()) : embedKind === "openai" ? openai() : new MockProvider(dim);

  return { provider, embedder };
}
