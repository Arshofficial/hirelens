import { estimateTokens } from "./text.js";

export type Chunk = { ord: number; content: string; tokenCount: number };

export type ChunkOptions = { maxChars?: number; overlapChars?: number };

/**
 * Paragraph-aware chunking. Resumes and JDs are short and list-heavy, so we pack whole
 * lines into chunks of ~maxChars and carry a small line overlap for context.
 */
export function chunkText(raw: string, opts: ChunkOptions = {}): Chunk[] {
  const maxChars = opts.maxChars ?? 700;
  const overlapChars = opts.overlapChars ?? 120;
  const lines = raw
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .flatMap((l) => splitLongLine(l, maxChars));

  const chunks: Chunk[] = [];
  let current: string[] = [];
  let size = 0;

  const flush = () => {
    if (!current.length) return;
    const content = current.join("\n");
    chunks.push({ ord: chunks.length, content, tokenCount: estimateTokens(content) });
    // overlap: keep trailing lines up to overlapChars
    const carry: string[] = [];
    let carrySize = 0;
    for (let i = current.length - 1; i >= 0; i--) {
      const l = current[i]!;
      if (carrySize + l.length > overlapChars) break;
      carry.unshift(l);
      carrySize += l.length + 1;
    }
    current = carry;
    size = carrySize;
  };

  for (const line of lines) {
    if (size + line.length + 1 > maxChars && size > overlapChars) flush();
    current.push(line);
    size += line.length + 1;
  }
  // final flush without carrying overlap into a new chunk
  if (current.length) {
    const content = current.join("\n");
    const last = chunks.at(-1);
    if (!last || !last.content.endsWith(content)) {
      chunks.push({ ord: chunks.length, content, tokenCount: estimateTokens(content) });
    }
  }
  return chunks;
}

function splitLongLine(line: string, maxChars: number): string[] {
  if (line.length <= maxChars) return [line];
  const parts: string[] = [];
  let buf = "";
  for (const sentence of line.split(/(?<=[.!?;])\s+/)) {
    if (buf && buf.length + sentence.length + 1 > maxChars) {
      parts.push(buf);
      buf = "";
    }
    if (sentence.length > maxChars) {
      for (let i = 0; i < sentence.length; i += maxChars) parts.push(sentence.slice(i, i + maxChars));
    } else {
      buf = buf ? `${buf} ${sentence}` : sentence;
    }
  }
  if (buf) parts.push(buf);
  return parts;
}
