import { createHash } from "node:crypto";
import { contentWords } from "../lib/text.js";
import {
  l2normalize,
  type EmbeddingProvider,
  type EmbedTask,
  type JsonRequest,
  type LlmProvider,
  type StreamEvent,
  type StreamRequest,
} from "./types.js";

/**
 * Deterministic, offline provider for local dev, unit tests and the Playwright smoke test.
 * It is a keyword-overlap heuristic, NOT a model: it never appears in published eval numbers.
 */

type HintChunk = { id: string; content: string };
export type MatchHint = { task: "match"; resumeChunks: HintChunk[]; jdChunks: HintChunk[] };
export type TailorHint = { task: "tailor"; resumeChunks: HintChunk[]; requirements: string[] };
export type ChatHint = { task: "chat"; sources: { label: string; content: string }[]; question: string };
export type KitHint = { task: "kit"; resume: string; title: string; company: string; requirements: string[] };
export type ConverseHint = { task: "converse"; message: string; search: string | null };

const GENERIC = new Set(
  "experience years year strong knowledge ability skills skill working work team plus good excellent understanding proficiency proficient familiarity familiar solid hands-on including etc must nice have preferred bonus required requirements role candidate ideal looking least minimum building production apps consuming".split(
    " ",
  ),
);

const keywords = (s: string) => [...new Set(contentWords(s).filter((w) => !GENERIC.has(w) && !/^\d+\+?$/.test(w)))];

function lines(chunks: HintChunk[]) {
  return chunks.flatMap((c) =>
    c.content
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => ({ chunkId: c.id, line: l })),
  );
}

const strip = (l: string) => l.replace(/^(?:[-*•▪●◦·\s]+|\d+[.)]\s+)/, "").trim();

function extractRequirements(jd: HintChunk[]) {
  const must: string[] = [];
  const nice: string[] = [];
  let section: "must" | "nice" = "must";
  for (const { line } of lines(jd)) {
    const lower = line.toLowerCase();
    if (/nice to have|preferred|bonus|good to have|\bplus\b:?$/.test(lower) && line.length < 60) {
      section = "nice";
      continue;
    }
    if (/requirements|must have|qualifications|what you.ll need/.test(lower) && line.length < 60) {
      section = "must";
      continue;
    }
    const isItem = /^[-*•▪●◦·]|^\d+[.)]/.test(line);
    if (!isItem) continue;
    const req = strip(line);
    if (req.length < 12 || keywords(req).length === 0) continue;
    (section === "must" ? must : nice).push(req);
  }
  return { must: must.slice(0, 12), nice: nice.slice(0, 8) };
}

function bestEvidence(req: string, resume: HintChunk[]) {
  const kws = keywords(req);
  const resumeLines = lines(resume);
  let best = { chunkId: "", line: "", overlap: 0 };
  for (const rl of resumeLines) {
    const words = new Set(contentWords(rl.line));
    const overlap = kws.filter((k) => words.has(k)).length;
    if (overlap > best.overlap) best = { ...rl, overlap };
  }
  const ratio = kws.length ? best.overlap / kws.length : 0;
  return { ...best, ratio, kws };
}

const clip = (s: string, n = 200) => (s.length <= n ? s : s.slice(0, s.lastIndexOf(" ", n) > 20 ? s.lastIndexOf(" ", n) : n));

function mockMatch(h: MatchHint) {
  const { must, nice } = extractRequirements(h.jdChunks);
  const resumeWords = new Set(h.resumeChunks.flatMap((c) => contentWords(c.content)));
  const missing = new Set<string>();
  const assess = (req: string) => {
    const ev = bestEvidence(req, h.resumeChunks);
    const status = ev.ratio >= 0.5 ? "met" : ev.ratio >= 0.25 ? "partial" : "missing";
    ev.kws.filter((k) => !resumeWords.has(k) && k.length > 2).forEach((k) => missing.add(k));
    return {
      requirement: req.slice(0, 300),
      status,
      evidence: status === "missing" || !ev.chunkId ? [] : [{ chunkId: ev.chunkId, quote: clip(strip(ev.line)) }],
    } as const;
  };
  const mustHave = must.map(assess);
  const niceToHave = nice.map(assess);
  const val = (r: { status: string }) => (r.status === "met" ? 1 : r.status === "partial" ? 0.5 : 0);
  const avg = (rs: { status: string }[]) => (rs.length ? rs.reduce((s, r) => s + val(r), 0) / rs.length : null);
  const m = avg(mustHave);
  const n = avg(niceToHave);
  const score = Math.round(100 * (m === null ? (n ?? 0) : n === null ? m : 0.75 * m + 0.25 * n));
  return {
    score,
    summary: `Heuristic (mock provider) match: ${mustHave.filter((r) => r.status === "met").length}/${mustHave.length} must-haves met.`,
    mustHave,
    niceToHave,
    missingKeywords: [...missing].slice(0, 15),
  };
}

function mockTailor(h: TailorHint) {
  const used = new Set<string>();
  const bullets = [];
  for (const req of h.requirements) {
    const ev = bestEvidence(req, h.resumeChunks);
    if (!ev.chunkId || ev.ratio < 0.25 || used.has(ev.line)) continue;
    used.add(ev.line);
    const quote = clip(strip(ev.line));
    bullets.push({ text: quote.length >= 10 ? quote : `${quote} (from resume)`, sourceChunkId: ev.chunkId, sourceQuote: quote, targetsRequirement: req.slice(0, 300) });
    if (bullets.length >= 5) break;
  }
  return { bullets };
}

/** Offline kit: the original resume (truthful by construction), with a role line, and a templated note. */
function mockKit(h: KitHint) {
  const resume = `${h.resume.trim()}\n\nTarget role: ${h.title} at ${h.company}`.slice(0, 13_000);
  return {
    resume: resume.length >= 50 ? resume : `${resume}\n(Test resume text)`.padEnd(60, "."),
    changes: ["Added a target-role line (offline mock: no rewording)."],
    gaps: h.requirements.slice(0, 2),
    coverNote: `Test cover note: I'd like to apply for ${h.title} at ${h.company}. My resume shows the experience most relevant to this role.`,
    answers: [{ question: `Why ${h.company}?`, answer: "(add yours)" }],
  };
}

function mockChat(h: ChatHint): string {
  const q = new Set(keywords(h.question));
  const ranked = h.sources
    .map((s) => ({ s, hits: keywords(s.content).filter((k) => q.has(k)).length }))
    .sort((a, b) => b.hits - a.hits)
    .slice(0, 2);
  if (!ranked.length || ranked[0]!.hits === 0) return "I couldn't find that in your documents.";
  return ranked
    .map(({ s }) => {
      // quote the line of the chunk that best matches the question
      const lines = s.content.split("\n").filter((l) => l.trim().length > 15);
      const best = lines.map((l) => ({ l, hits: keywords(l).filter((k) => q.has(k)).length })).sort((a, b) => b.hits - a.hits)[0]?.l ?? s.content;
      return `${clip(strip(best), 220)} [${s.label}]`;
    })
    .join(" ");
}

/** Deterministic "missing from your resume" items: GitHub repositories, or LinkedIn lines the resume lacks. */
function mockExtras(h: { source: string; text: string; resume: string }) {
  const have = h.resume.toLowerCase();
  if (h.source === "github") {
    const items = [...h.text.matchAll(/^Repository: (.+?) \((https:\/\/github\.com\/[^)]+)\)\nDescription: (.*)$/gm)]
      .filter((m) => !have.includes(m[1]!.toLowerCase()))
      .map((m) => ({ section: "Projects", text: `${m[1]}: ${m[3] || "a project on GitHub"}`, ref: m[2] }));
    return { items: items.slice(0, 5) };
  }
  const lines = h.text.split("\n").map((l) => l.trim()).filter((l) => l.length > 12 && !have.includes(l.toLowerCase()));
  return { items: lines.slice(0, 3).map((l) => ({ section: /certif/i.test(l) ? "Certifications" : "Achievements", text: l.slice(0, 200), ref: null })) };
}

export class MockProvider implements LlmProvider, EmbeddingProvider {
  readonly name = "mock";
  readonly generationModel = "mock-heuristic-v1";
  readonly embeddingModel = "mock-hash-embed-v1";
  constructor(readonly dim: number) {}

  async generateJson(req: JsonRequest) {
    const h = req.hint as MatchHint | TailorHint | ConverseHint | KitHint | undefined;
    const out =
      (h as { task?: string } | undefined)?.task === "extras"
        ? mockExtras(h as unknown as { source: string; text: string; resume: string })
        : (h as { task?: string } | undefined)?.task === "vic"
        ? { reply: "Test Vic reply: Hirelens AI finds live jobs, ranks them against your resume and helps you apply.", shareLink: true }
        : h?.task === "kit"
        ? mockKit(h)
        : h?.task === "match"
        ? mockMatch(h)
        : h?.task === "tailor"
          ? mockTailor(h)
          : h?.task === "converse"
            ? {
                reply: h.search
                  ? `Happy to help with that. Here are postings from the live pool for “${h.search}”. Want me to narrow it by city or remote?`
                  : "Happy to help. Tell me the kind of role you're after, or attach your resume with + and I'll rank jobs by how well they fit you.",
                search: h.search,
              }
            : {};
    const text = JSON.stringify(out);
    return { text, usage: { inputTokens: Math.ceil(req.prompt.length / 4), outputTokens: Math.ceil(text.length / 4) } };
  }

  async *stream(req: StreamRequest): AsyncIterable<StreamEvent> {
    const h = req.hint as ChatHint | undefined;
    const answer = h?.task === "chat" ? mockChat(h) : "Mock provider: no answer.";
    for (const piece of answer.match(/\S+\s*/g) ?? []) yield { delta: piece };
    yield { usage: { inputTokens: Math.ceil(req.prompt.length / 4), outputTokens: Math.ceil(answer.length / 4) } };
  }

  async embed(texts: string[], _task: EmbedTask) {
    const vectors = texts.map((t) => {
      const v = new Array<number>(this.dim).fill(0);
      for (const w of contentWords(t)) {
        const h = createHash("md5").update(w).digest();
        const idx = h.readUInt32BE(0) % this.dim;
        v[idx]! += h[4]! & 1 ? 1 : -1;
      }
      return l2normalize(v);
    });
    return { vectors, usage: { inputTokens: texts.reduce((s, t) => s + Math.ceil(t.length / 4), 0), outputTokens: 0 } };
  }
}
