export type Usage = { inputTokens: number; outputTokens: number };

export type JsonRequest = {
  system: string;
  prompt: string;
  /** Plain JSON Schema (no $ref) describing the expected output. */
  jsonSchema: Record<string, unknown>;
  temperature?: number;
  /** Structured inputs used only by the deterministic mock provider. Real providers ignore it. */
  hint?: unknown;
};

export type StreamRequest = { system: string; prompt: string; temperature?: number; hint?: unknown };

export type StreamEvent = { delta?: string; usage?: Usage };

export type EmbedTask = "document" | "query";

export interface LlmProvider {
  readonly name: string;
  readonly generationModel: string;
  generateJson(req: JsonRequest, signal: AbortSignal): Promise<{ text: string; usage: Usage }>;
  stream(req: StreamRequest, signal: AbortSignal): AsyncIterable<StreamEvent>;
}

export interface EmbeddingProvider {
  readonly name: string;
  readonly embeddingModel: string;
  readonly dim: number;
  embed(texts: string[], task: EmbedTask, signal: AbortSignal): Promise<{ vectors: number[][]; usage: Usage }>;
}

/** Thrown by adapters; `retryable` drives queue backoff. */
export class ProviderError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = "ProviderError";
  }
}

export function l2normalize(v: number[]): number[] {
  const n = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
  return v.map((x) => x / n);
}

export async function* readSse(body: ReadableStream<Uint8Array>): AsyncIterable<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let idx: number;
    while ((idx = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (line.startsWith("data:")) yield line.slice(5).trim();
    }
  }
  const tail = buf.trim();
  if (tail.startsWith("data:")) yield tail.slice(5).trim();
}

export async function ensureOk(res: Response, provider: string): Promise<void> {
  if (res.ok) return;
  const body = (await res.text().catch(() => "")).slice(0, 500);
  const retryable = res.status === 429 || res.status >= 500;
  throw new ProviderError(`${provider} HTTP ${res.status}: ${body}`, res.status, retryable);
}
