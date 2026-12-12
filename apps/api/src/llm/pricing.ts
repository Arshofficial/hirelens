/**
 * Estimated USD per 1M tokens at the providers' public paid-tier list prices.
 * On the Gemini free tier the actual bill is $0 — these numbers answer
 * "what would this cost at scale?". Override with PRICING_JSON if prices change.
 */
type Price = { input: number; output: number };

const DEFAULT_PRICES: Record<string, Price> = {
  "gemini-2.5-flash": { input: 0.3, output: 2.5 },
  "gemini-2.5-flash-lite": { input: 0.1, output: 0.4 },
  "gemini-embedding-001": { input: 0.15, output: 0 },
  "gpt-4o-mini": { input: 0.15, output: 0.6 },
  "text-embedding-3-small": { input: 0.02, output: 0 },
  "llama-3.3-70b-versatile": { input: 0.59, output: 0.79 },
  "mock-heuristic-v1": { input: 0, output: 0 },
  "mock-hash-embed-v1": { input: 0, output: 0 },
};

function prices(): Record<string, Price> {
  const raw = process.env.PRICING_JSON;
  if (!raw) return DEFAULT_PRICES;
  try {
    return { ...DEFAULT_PRICES, ...(JSON.parse(raw) as Record<string, Price>) };
  } catch {
    return DEFAULT_PRICES;
  }
}

export function estimateCostUsd(model: string, inputTokens: number, outputTokens: number): number {
  const p = prices()[model];
  if (!p) return 0;
  return (inputTokens * p.input + outputTokens * p.output) / 1_000_000;
}

export function isPriced(model: string): boolean {
  return model in prices();
}
