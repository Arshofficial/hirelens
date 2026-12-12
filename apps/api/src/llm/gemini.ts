import {
  ensureOk,
  l2normalize,
  readSse,
  type EmbeddingProvider,
  type EmbedTask,
  type JsonRequest,
  type LlmProvider,
  type StreamEvent,
  type StreamRequest,
  type Usage,
} from "./types.js";

const BASE = "https://generativelanguage.googleapis.com/v1beta";

type GeminiResponse = {
  candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
};

function usageOf(r: GeminiResponse): Usage {
  const m = r.usageMetadata ?? {};
  return {
    inputTokens: m.promptTokenCount ?? 0,
    // thinking tokens are billed as output
    outputTokens: (m.candidatesTokenCount ?? 0) + (m.thoughtsTokenCount ?? 0),
  };
}

function textOf(r: GeminiResponse): string {
  return (r.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? "").join("");
}

export class GeminiProvider implements LlmProvider, EmbeddingProvider {
  readonly name = "gemini";
  constructor(
    private readonly apiKey: string,
    readonly generationModel: string,
    readonly embeddingModel: string,
    readonly dim: number,
  ) {}

  private headers() {
    return { "content-type": "application/json", "x-goog-api-key": this.apiKey };
  }

  private generationConfig(temperature: number) {
    const cfg: Record<string, unknown> = { temperature };
    // 2.5 Flash thinks by default; for extraction-style tasks we turn it off to save latency and tokens.
    if (this.generationModel.startsWith("gemini-2.5-flash")) cfg.thinkingConfig = { thinkingBudget: 0 };
    return cfg;
  }

  async generateJson(req: JsonRequest, signal: AbortSignal) {
    const res = await fetch(`${BASE}/models/${this.generationModel}:generateContent`, {
      method: "POST",
      headers: this.headers(),
      signal,
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: req.system }] },
        contents: [{ role: "user", parts: [{ text: req.prompt }] }],
        generationConfig: {
          ...this.generationConfig(req.temperature ?? 0),
          responseMimeType: "application/json",
          responseJsonSchema: req.jsonSchema,
        },
      }),
    });
    await ensureOk(res, "gemini");
    const json = (await res.json()) as GeminiResponse;
    return { text: textOf(json), usage: usageOf(json) };
  }

  async *stream(req: StreamRequest, signal: AbortSignal): AsyncIterable<StreamEvent> {
    const res = await fetch(`${BASE}/models/${this.generationModel}:streamGenerateContent?alt=sse`, {
      method: "POST",
      headers: this.headers(),
      signal,
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: req.system }] },
        contents: [{ role: "user", parts: [{ text: req.prompt }] }],
        generationConfig: this.generationConfig(req.temperature ?? 0.2),
      }),
    });
    await ensureOk(res, "gemini");
    let last: Usage | undefined;
    for await (const data of readSse(res.body!)) {
      const chunk = JSON.parse(data) as GeminiResponse;
      const delta = textOf(chunk);
      if (delta) yield { delta };
      if (chunk.usageMetadata) last = usageOf(chunk);
    }
    if (last) yield { usage: last };
  }

  async embed(texts: string[], task: EmbedTask, signal: AbortSignal) {
    const model = `models/${this.embeddingModel}`;
    const vectors: number[][] = [];
    // batchEmbedContents accepts up to 100 requests
    for (let i = 0; i < texts.length; i += 100) {
      const batch = texts.slice(i, i + 100);
      const res = await fetch(`${BASE}/${model}:batchEmbedContents`, {
        method: "POST",
        headers: this.headers(),
        signal,
        body: JSON.stringify({
          requests: batch.map((t) => ({
            model,
            content: { parts: [{ text: t }] },
            taskType: task === "query" ? "RETRIEVAL_QUERY" : "RETRIEVAL_DOCUMENT",
            outputDimensionality: this.dim,
          })),
        }),
      });
      await ensureOk(res, "gemini");
      const json = (await res.json()) as { embeddings: { values: number[] }[] };
      // Truncated (MRL) gemini-embedding-001 vectors must be re-normalised for cosine search.
      vectors.push(...json.embeddings.map((e) => l2normalize(e.values)));
    }
    // The embeddings endpoint doesn't return usage; estimate (≈4 chars/token).
    const inputTokens = texts.reduce((s, t) => s + Math.ceil(t.length / 4), 0);
    return { vectors, usage: { inputTokens, outputTokens: 0 } };
  }
}
