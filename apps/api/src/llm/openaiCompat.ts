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

type ChatResponse = {
  choices: { message?: { content?: string }; delta?: { content?: string } }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
};

const usageOf = (u?: ChatResponse["usage"]): Usage => ({
  inputTokens: u?.prompt_tokens ?? 0,
  outputTokens: u?.completion_tokens ?? 0,
});

/** OpenAI and Groq share the Chat Completions wire format. */
export class OpenAICompatProvider implements LlmProvider, EmbeddingProvider {
  constructor(
    readonly name: "openai" | "groq" | "openrouter",
    private readonly apiKey: string,
    private readonly baseUrl: string,
    readonly generationModel: string,
    readonly embeddingModel: string,
    readonly dim: number,
  ) {}

  private headers() {
    return { "content-type": "application/json", authorization: `Bearer ${this.apiKey}` };
  }

  async generateJson(req: JsonRequest, signal: AbortSignal) {
    // Groq: json_object mode, schema goes in the prompt. OpenAI: native json_schema.
    const response_format =
      this.name === "openai"
        ? { type: "json_schema", json_schema: { name: "output", schema: req.jsonSchema, strict: false } }
        : { type: "json_object" };
    const system =
      this.name === "openai" ? req.system : `${req.system}\n\nReturn only JSON matching this JSON Schema:\n${JSON.stringify(req.jsonSchema)}`;
    const res = await fetch(`${this.baseUrl}/chat/completions`, {
      method: "POST",
      headers: this.headers(),
      signal,
      body: JSON.stringify({
        model: this.generationModel,
        temperature: req.temperature ?? 0,
        response_format,
        messages: [
          { role: "system", content: system },
          { role: "user", content: req.prompt },
        ],
      }),
    });
    await ensureOk(res, this.name);
    const json = (await res.json()) as ChatResponse;
    return { text: json.choices[0]?.message?.content ?? "", usage: usageOf(json.usage) };
  }

  async *stream(req: StreamRequest, signal: AbortSignal): AsyncIterable<StreamEvent> {
    const res = await fetch(`${this.baseUrl}/chat/completions`, {
      method: "POST",
      headers: this.headers(),
      signal,
      body: JSON.stringify({
        model: this.generationModel,
        temperature: req.temperature ?? 0.2,
        stream: true,
        stream_options: { include_usage: true },
        messages: [
          { role: "system", content: req.system },
          { role: "user", content: req.prompt },
        ],
      }),
    });
    await ensureOk(res, this.name);
    for await (const data of readSse(res.body!)) {
      if (data === "[DONE]") break;
      const chunk = JSON.parse(data) as ChatResponse;
      const delta = chunk.choices[0]?.delta?.content;
      if (delta) yield { delta };
      if (chunk.usage) yield { usage: usageOf(chunk.usage) };
    }
  }

  async embed(texts: string[], _task: EmbedTask, signal: AbortSignal) {
    const res = await fetch(`${this.baseUrl}/embeddings`, {
      method: "POST",
      headers: this.headers(),
      signal,
      body: JSON.stringify({ model: this.embeddingModel, input: texts, dimensions: this.dim }),
    });
    await ensureOk(res, this.name);
    const json = (await res.json()) as { data: { embedding: number[] }[]; usage?: { prompt_tokens?: number } };
    return {
      vectors: json.data.map((d) => l2normalize(d.embedding)),
      usage: { inputTokens: json.usage?.prompt_tokens ?? 0, outputTokens: 0 },
    };
  }
}
