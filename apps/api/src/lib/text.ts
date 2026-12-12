import { createHash } from "node:crypto";

export function sha256(input: string | Buffer): string {
  return createHash("sha256").update(input).digest("hex");
}

/** Normalise for quote matching: unify quotes/dashes/whitespace, lowercase. */
export function normalizeForMatch(s: string): string {
  return s
    .normalize("NFKC")
    .replace(/[‘’‛]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[‐-―]/g, "-")
    .replace(/[•▪●◦·]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** True when `quote` appears verbatim (after normalisation) inside `source`. */
export function quoteAppearsIn(quote: string, source: string): boolean {
  const q = normalizeForMatch(quote).replace(/^["'.…\s]+|["'.…\s]+$/g, "");
  if (q.length < 3) return false;
  return normalizeForMatch(source).includes(q);
}

/** Rough token estimate (≈4 chars/token) for budgets when the provider gives no usage. */
export function estimateTokens(s: string): number {
  return Math.ceil(s.length / 4);
}

const STOP = new Set(
  "a an and are as at be by for from has have in is it of on or that the to with will you your we our this using use used".split(
    " ",
  ),
);

export function contentWords(s: string): string[] {
  return normalizeForMatch(s)
    .replace(/[^a-z0-9+#.\s-]/g, " ")
    .split(/\s+/)
    .map((w) => w.replace(/^[.-]+|[.-]+$/g, ""))
    .filter((w) => w.length > 1 && !STOP.has(w));
}

export function numbersIn(s: string): string[] {
  return (s.match(/\d+(?:[.,]\d+)?/g) ?? []).map((n) => n.replace(",", "."));
}
