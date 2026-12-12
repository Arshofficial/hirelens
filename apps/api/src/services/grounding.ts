import type { MatchReport, TailorBullet } from "@hirelens/shared";
import { contentWords, numbersIn, quoteAppearsIn } from "../lib/text.js";

export type ChunkRef = { id: string; label: string; content: string; documentId: string; ord: number };

/**
 * Verify every evidence quote: the cited chunk must be a resume chunk and the quote must
 * appear verbatim in it. Invalid evidence is dropped; a "met" requirement left with no valid
 * evidence is downgraded to "partial". Labels (R3) are rewritten to real chunk UUIDs.
 */
export function validateCitations(report: MatchReport, resumeChunks: Map<string, ChunkRef>) {
  let total = 0;
  let valid = 0;
  const fix = (reqs: MatchReport["mustHave"]) =>
    reqs.map((r) => {
      const evidence = r.evidence.flatMap((e) => {
        total++;
        const chunk = resumeChunks.get(e.chunkId.trim());
        if (!chunk || !quoteAppearsIn(e.quote, chunk.content)) return [];
        valid++;
        return [{ chunkId: chunk.id, quote: e.quote.trim() }];
      });
      const status = r.status === "met" && evidence.length === 0 ? ("partial" as const) : r.status;
      return { ...r, status, evidence: r.status === "missing" ? [] : evidence };
    });
  const out: MatchReport = { ...report, mustHave: fix(report.mustHave), niceToHave: fix(report.niceToHave) };
  return { report: out, citations: { total, valid } };
}

export type BulletVerdict = { ok: true; chunk: ChunkRef } | { ok: false; reason: string };

/**
 * A tailored bullet is accepted only if:
 *  - it cites a chunk of THIS resume,
 *  - its sourceQuote appears verbatim in that chunk,
 *  - every number in the bullet appears in the chunk (no invented metrics),
 *  - most of its content words come from the chunk (no invented tools/claims).
 */
export function checkBullet(b: TailorBullet, resumeChunks: Map<string, ChunkRef>, minOverlap = 0.6): BulletVerdict {
  const chunk = resumeChunks.get(b.sourceChunkId.trim());
  if (!chunk) return { ok: false, reason: "No source: cited chunk is not part of this resume" };
  if (!quoteAppearsIn(b.sourceQuote, chunk.content)) return { ok: false, reason: "Source quote not found in the cited resume chunk" };
  const chunkNums = new Set(numbersIn(chunk.content));
  const invented = numbersIn(b.text).filter((n) => !chunkNums.has(n));
  if (invented.length) return { ok: false, reason: `Contains numbers not in the resume: ${invented.join(", ")}` };
  const chunkWords = new Set(contentWords(chunk.content));
  const words = contentWords(b.text).filter((w) => w.length > 3);
  if (words.length) {
    const covered = words.filter((w) => chunkWords.has(w) || [...chunkWords].some((c) => c.length > 4 && (c.startsWith(w.slice(0, 5)) || w.startsWith(c.slice(0, 5))))).length;
    if (covered / words.length < minOverlap) {
      return { ok: false, reason: "Too many claims that don't appear in the cited resume chunk" };
    }
  }
  return { ok: true, chunk };
}
