import type { ResumeStyle } from "@hirelens/shared";
import { DOCX, PDF } from "./parse.js";

/** Read how an uploaded resume looks (fonts, sizes, alignment, headings, bullets, dates). Best effort: null if unreadable. */
export async function extractResumeStyle(buf: Uint8Array, mime: string): Promise<ResumeStyle | null> {
  try {
    if (mime === PDF) return await fromPdf(buf);
    if (mime === DOCX) return await fromDocx(buf);
  } catch {
    /* a style we can't read just means the default look */
  }
  return null;
}

const SERIF = /serif(?!.*sans)|times|roman|garamond|georgia|cambria|book|minion|palatino|caslon|baskerville|merriweather|charter|didot|bodoni|caladea/i;
const KNOWN: [RegExp, string][] = [
  [/liberation\s*sans|arial|helvetica(?!\s*neue)|arimo/i, "Arial, Helvetica, 'Liberation Sans', sans-serif"],
  [/helvetica\s*neue/i, "'Helvetica Neue', Helvetica, Arial, sans-serif"],
  [/calibri|carlito/i, "Calibri, Carlito, 'Segoe UI', Arial, sans-serif"],
  [/cambria|caladea/i, "Cambria, Caladea, Georgia, serif"],
  [/times|liberation\s*serif|tinos/i, "'Times New Roman', Times, 'Liberation Serif', serif"],
  [/garamond/i, "Garamond, 'EB Garamond', Georgia, serif"],
  [/georgia|gelasio/i, "Georgia, Gelasio, serif"],
  [/roboto/i, "Roboto, Arial, sans-serif"],
  [/open\s*sans/i, "'Open Sans', Arial, sans-serif"],
  [/lato/i, "Lato, Arial, sans-serif"],
  [/source\s*sans/i, "'Source Sans Pro', 'Source Sans 3', Arial, sans-serif"],
  [/inter\b/i, "Inter, Arial, sans-serif"],
  [/montserrat/i, "Montserrat, Arial, sans-serif"],
  [/verdana|dejavu\s*sans/i, "Verdana, 'DejaVu Sans', sans-serif"],
  [/tahoma/i, "Tahoma, Verdana, sans-serif"],
  [/segoe/i, "'Segoe UI', Arial, sans-serif"],
  [/aptos/i, "Aptos, Calibri, Arial, sans-serif"],
];

/** "BAAAAA+LiberationSans-Bold" → a CSS font stack. */
export function fontStack(raw: string): string {
  const base = raw.replace(/^[A-Z]{6}\+/, "").replace(/[-,](Bold|Italic|Oblique|Regular|Semibold|SemiBold|Medium|Light|Black|Heavy|BoldItalic|MT|PS|PSMT)+$/gi, "");
  const spaced = base.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/MT$|PS$/g, "").trim();
  for (const [re, stack] of KNOWN) if (re.test(spaced) || re.test(base)) return stack;
  const generic = SERIF.test(spaced) ? "serif" : "sans-serif";
  return spaced ? `'${spaced.replace(/'/g, "")}', ${generic === "serif" ? "Georgia, " : "Arial, "}${generic}` : generic;
}

const isBold = (name: string) => /bold|black|heavy|semibold|demi/i.test(name);
const BULLETS = /^[•●▪■–—◦‣⁃➢→·*-]$/;
const DATEISH = /(?:19|20)\d{2}|present|current/i;
const median = (xs: number[]) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]! : 0);
const r1 = (n: number) => Math.round(n * 2) / 2;

type Item = { s: string; h: number; x: number; y: number; w: number; bold: boolean; font: string };
type Line = { items: Item[]; text: string; h: number; x0: number; x1: number; bold: boolean; page: number };

async function fromPdf(buf: Uint8Array): Promise<ResumeStyle | null> {
  const { getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(buf), { fontExtraProperties: true } as never);
  const lines: Line[] = [];
  const fontChars = new Map<string, number>();
  let pageW = 595;
  let pageH = 842;
  let rules = 0;
  let drawnDots = 0;
  for (let p = 1; p <= Math.min(pdf.numPages, 3); p++) {
    const page = await pdf.getPage(p);
    const vp = page.getViewport({ scale: 1 });
    pageW = vp.width;
    pageH = vp.height;
    const ops = await page.getOperatorList();
    // Drawn shapes: long thin bars are heading rules, tiny squares are drawn bullets.
    for (const args of ops.argsArray) {
      const bbox = Array.isArray(args) ? args[args.length - 1] : null;
      if (!bbox || typeof bbox !== "object" || !("3" in bbox)) continue;
      const w = Math.abs(Number(bbox[2]) - Number(bbox[0]));
      const h = Math.abs(Number(bbox[3]) - Number(bbox[1]));
      if (w > 150 && h < w / 60) rules++;
      else if (w > 0 && w < 12 && h > 0 && h < 12 && Math.abs(w - h) < 2) drawnDots++;
    }
    const tc = await page.getTextContent();
    const items: Item[] = [];
    for (const it of tc.items as { str: string; height: number; width: number; transform: number[]; fontName: string }[]) {
      if (!it.str || !it.str.trim()) continue;
      let font = it.fontName;
      try {
        font = (page.commonObjs.get(it.fontName) as { name?: string })?.name ?? it.fontName;
      } catch {
        /* font object not loaded */
      }
      fontChars.set(font, (fontChars.get(font) ?? 0) + it.str.length);
      items.push({ s: it.str, h: it.height || Math.abs(it.transform[3]!), x: it.transform[4]!, y: it.transform[5]!, w: it.width, bold: isBold(font), font });
    }
    // Group into lines by baseline.
    items.sort((a, b) => b.y - a.y || a.x - b.x);
    for (const it of items) {
      const last = lines[lines.length - 1];
      if (last && last.page === p && Math.abs(last.items[0]!.y - it.y) < Math.max(2, it.h * 0.35)) last.items.push(it);
      else lines.push({ items: [it], text: "", h: 0, x0: 0, x1: 0, bold: false, page: p });
    }
  }
  for (const l of lines) {
    l.items.sort((a, b) => a.x - b.x);
    l.text = l.items.map((i) => i.s).join(" ").replace(/\s+/g, " ").trim();
    l.h = Math.max(...l.items.map((i) => i.h));
    l.x0 = Math.min(...l.items.map((i) => i.x));
    l.x1 = Math.max(...l.items.map((i) => i.x + i.w));
    const chars = l.items.reduce((n, i) => n + i.s.length, 0);
    l.bold = l.items.filter((i) => i.bold).reduce((n, i) => n + i.s.length, 0) / Math.max(1, chars) > 0.7;
  }
  if (lines.length < 5) return null;

  // Body size: the most common height by characters.
  const byH = new Map<number, number>();
  for (const l of lines) for (const i of l.items) byH.set(r1(i.h), (byH.get(r1(i.h)) ?? 0) + i.s.length);
  const bodyPt = [...byH.entries()].sort((a, b) => b[1] - a[1])[0]![0];
  const mainFont = [...fontChars.entries()].filter(([f]) => !isBold(f)).sort((a, b) => b[1] - a[1])[0]?.[0] ?? [...fontChars.keys()][0] ?? "";

  const left = Math.min(...lines.map((l) => l.x0));
  const centered = (l: Line) => Math.abs((l.x0 + l.x1) / 2 - pageW / 2) < pageW * 0.06 && l.x0 > left + 8;
  const name = lines[0]!;
  const contact = lines[1]!;

  // Section headings: short lines, bold or capitals or larger, no dates, not the name.
  const headingLines = lines.slice(1).filter((l) => {
    const t = l.text;
    if (t.length < 3 || t.length > 45 || /[.@]$/.test(t) || DATEISH.test(t) || t.split(" ").length > 6) return false;
    const caps = t === t.toUpperCase() && /[A-Z]{3}/.test(t);
    return (caps && (l.bold || l.h >= bodyPt)) || (l.bold && l.h >= bodyPt + 1) || l.h >= bodyPt * 1.2;
  });
  const headings = [...new Set(headingLines.map((l) => l.text.replace(/:$/, "")))].slice(0, 14);

  // Dates on the right: lines whose last item is a date sitting near the right margin.
  const rightEdge = Math.max(...lines.map((l) => l.x1));
  const dated = lines.filter((l) => l.items.length > 1 && DATEISH.test(l.items[l.items.length - 1]!.s) && l.items[l.items.length - 1]!.x > pageW * 0.55);
  const rightDates = dated.length >= 2 && dated.filter((l) => rightEdge - l.x1 < 20).length >= dated.length / 2;
  const entryBold = dated.length ? dated.filter((l) => l.items[0]!.bold).length >= dated.length / 2 : true;
  const labelLines = lines.filter((l) => /^[A-Za-z][A-Za-z &/+.-]{1,30}:/.test(l.text));
  const labelBold = labelLines.length ? labelLines.filter((l) => l.items[0]!.bold).length >= labelLines.length / 2 : true;
  const bulletItems = lines.map((l) => l.items[0]!.s.trim()).filter((s) => BULLETS.test(s));
  const bullet = bulletItems.length ? mode(bulletItems) : drawnDots >= 3 ? "•" : "•";

  // Line spacing: the usual gap between consecutive body lines on a page.
  const gaps: number[] = [];
  for (let k = 1; k < lines.length; k++) {
    const a = lines[k - 1]!;
    const b = lines[k]!;
    if (a.page === b.page && r1(a.h) === bodyPt && r1(b.h) === bodyPt) gaps.push(a.items[0]!.y - b.items[0]!.y);
  }
  const lineHeight = Math.round(clamp(median(gaps.filter((g) => g > 0)) / bodyPt || 1.3, 1.05, 1.8) * 100) / 100;

  return {
    font: fontStack(mainFont),
    bodyPt: clamp(bodyPt, 8, 13),
    lineHeight,
    namePt: clamp(r1(name.h), bodyPt, 30),
    nameAlign: centered(name) ? "center" : "left",
    contactAlign: centered(contact) ? "center" : "left",
    headingPt: clamp(r1(median(headingLines.map((l) => l.h)) || bodyPt + 1), bodyPt, 20),
    headingBold: headingLines.length ? headingLines.filter((l) => l.bold).length >= headingLines.length / 2 : true,
    headingCaps: headingLines.length ? headingLines.filter((l) => l.text === l.text.toUpperCase()).length >= headingLines.length / 2 : true,
    headingRule: rules >= Math.min(2, Math.max(1, headings.length)),
    entryBold,
    rightDates,
    labelBold,
    bullet,
    marginMm: clamp(Math.round((left * 25.4) / 72), 8, 25),
    page: Math.abs(pageH - 792) < 12 ? "Letter" : "A4",
    headings,
  };
}

function mode(xs: string[]): string {
  const m = new Map<string, number>();
  for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1])[0]![0];
}
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

async function fromDocx(buf: Uint8Array): Promise<ResumeStyle | null> {
  const JSZip = (await import("jszip")).default;
  const zip = await JSZip.loadAsync(buf);
  const styles = (await zip.file("word/styles.xml")?.async("string")) ?? "";
  const doc = (await zip.file("word/document.xml")?.async("string")) ?? "";
  if (!doc) return null;
  const attr = (xml: string, tag: string, a: string) => xml.match(new RegExp(`<w:${tag}\\b[^>]*w:${a}="([^"]+)"`))?.[1];
  const defaults = styles.match(/<w:docDefaults>[\s\S]*?<\/w:docDefaults>/)?.[0] ?? "";
  let font = attr(defaults, "rFonts", "ascii") ?? attr(styles, "rFonts", "ascii") ?? "Calibri";
  if (/theme/i.test(font)) font = "Calibri";
  const sz = Number(attr(defaults, "sz", "val") ?? 22) / 2;

  // Paragraphs with their text, style, alignment and run formatting.
  const paras = [...doc.matchAll(/<w:p\b[\s\S]*?<\/w:p>/g)].map((m) => {
    const x = m[0];
    const text = [...x.matchAll(/<w:t\b[^>]*>([^<]*)<\/w:t>/g)].map((t) => t[1]).join("").trim();
    const size = Number(attr(x, "sz", "val") ?? sz * 2) / 2;
    return {
      text,
      style: attr(x, "pStyle", "val") ?? "",
      center: /<w:jc w:val="center"/.test(x),
      bold: /<w:b\/>|<w:b w:val="(1|true)"/.test(x),
      caps: /<w:caps\/>/.test(x),
      size,
      list: /<w:numPr>/.test(x),
      border: /<w:pBdr>[\s\S]*?<w:bottom/.test(x),
      runFont: attr(x, "rFonts", "ascii"),
    };
  }).filter((p) => p.text);
  if (paras.length < 5) return null;
  if (paras[0]!.runFont && !/theme/i.test(paras[0]!.runFont)) font = paras.find((p) => p.runFont && !p.bold)?.runFont ?? font;

  const heads = paras.slice(1).filter((p) => /heading/i.test(p.style) || (p.text.length <= 45 && !DATEISH.test(p.text) && (p.caps || (p.text === p.text.toUpperCase() && /[A-Z]{3}/.test(p.text))) && (p.bold || p.size > sz)));
  const styleBorder = /<w:style[^>]*w:styleId="Heading\d"[\s\S]*?<w:pBdr>[\s\S]*?<\/w:style>/.test(styles);
  const numbering = (await zip.file("word/numbering.xml")?.async("string")) ?? "";
  const lvlText = numbering.match(/<w:lvl w:ilvl="0"[\s\S]*?<w:lvlText w:val="([^"]*)"/)?.[1];
  const bullet = lvlText && lvlText.length === 1 && !/%/.test(lvlText) ? (/[]/.test(lvlText) ? "•" : lvlText) : "•";
  const dated = paras.filter((p) => /\t[^\t]*(?:19|20)\d{2}/.test(p.text) || /<w:tab\/>/.test(p.text));
  return {
    font: fontStack(font),
    bodyPt: clamp(sz, 8, 13),
    namePt: clamp(paras[0]!.size, sz, 30),
    nameAlign: paras[0]!.center ? "center" : "left",
    contactAlign: paras[1]!.center ? "center" : "left",
    headingPt: clamp(median(heads.map((h) => h.size)) || sz + 1, sz, 20),
    headingBold: heads.length ? heads.filter((h) => h.bold || /heading/i.test(h.style)).length >= heads.length / 2 : true,
    headingCaps: heads.length ? heads.filter((h) => h.caps || h.text === h.text.toUpperCase()).length >= heads.length / 2 : true,
    headingRule: heads.some((h) => h.border) || styleBorder,
    entryBold: true,
    rightDates: dated.length >= 2 || /<w:tab w:val="right"/.test(doc),
    labelBold: true,
    bullet,
    marginMm: clamp(Math.round(Number(attr(doc, "pgMar", "left") ?? 1440) / 56.7), 8, 25),
    page: Number(attr(doc, "pgSz", "w") ?? 11906) < 12000 ? "A4" : "Letter",
    headings: [...new Set(heads.map((h) => h.text.replace(/:$/, "")))].slice(0, 14),
  };
}
