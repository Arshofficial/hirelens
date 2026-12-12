import { AppError } from "./errors.js";

export const PDF = "application/pdf";
export const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/** Detect by magic bytes, not by the client-supplied type. */
export function sniffMime(buf: Uint8Array): string | null {
  if (buf.length > 4 && buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46) return PDF; // %PDF
  if (buf.length > 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04) return DOCX; // PK zip
  return null;
}

export async function extractText(buf: Uint8Array, mime: string): Promise<string> {
  if (mime === PDF) {
    const { extractText: pdfText, getDocumentProxy } = await import("unpdf");
    const pdf = await getDocumentProxy(new Uint8Array(buf));
    const { text } = await pdfText(pdf, { mergePages: true });
    return cleanup(text);
  }
  if (mime === DOCX) {
    const mammoth = await import("mammoth");
    const { value } = await mammoth.extractRawText({ buffer: Buffer.from(buf) });
    return cleanup(value);
  }
  throw new AppError("UNSUPPORTED_MEDIA", "Only PDF and DOCX resumes are supported");
}

export function cleanup(text: string): string {
  return text
    .replaceAll("\u0000", "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
