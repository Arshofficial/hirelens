import { resumeHtml, type ResumeStyle } from "@hirelens/shared";

/** Contact details read from the resume text, for filling the employer's form. */
export type ContactFields = { firstName?: string; lastName?: string; fullName?: string; email?: string; phone?: string; linkedin?: string; github?: string; website?: string };

export function contactFromResume(text: string, accountEmail?: string | null): ContactFields {
  const out: ContactFields = {};
  const email = text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0];
  out.email = email ?? accountEmail ?? undefined;
  const phone = text.match(/(?:\+\d{1,3}[\s-]?)?(?:\(\d{2,4}\)[\s-]?)?\d[\d\s-]{7,13}\d/)?.[0];
  if (phone && phone.replace(/\D/g, "").length >= 10) out.phone = phone.replace(/\s+/g, " ").trim();
  const url = (re: RegExp) => {
    const m = text.match(re)?.[0];
    return m ? (m.startsWith("http") ? m : `https://${m}`) : undefined;
  };
  out.linkedin = url(/(?:https?:\/\/)?(?:[a-z]{2,3}\.)?linkedin\.com\/in\/[A-Za-z0-9_%-]+/i);
  out.github = url(/(?:https?:\/\/)?github\.com\/[A-Za-z0-9_-]+/i);
  out.website = url(/(?:https?:\/\/)(?!.*(?:linkedin|github)\.com)[a-z0-9.-]+\.[a-z]{2,}(?:\/[^\s|,]*)?/i);
  // The name is usually the first short line made of words only.
  const first = text
    .split("\n")
    .map((l) => l.trim())
    .find((l) => l.length > 0);
  if (first && /^[\p{L}][\p{L} .'-]{1,60}$/u.test(first) && first.split(/\s+/).length <= 5) {
    const parts = first.split(/\s+/);
    out.fullName = first;
    out.firstName = parts[0];
    if (parts.length > 1) out.lastName = parts[parts.length - 1];
  }
  for (const k of Object.keys(out) as (keyof ContactFields)[]) if (!out[k]) delete out[k];
  return out;
}

export type LiveRequest = {
  url: string;
  viewport: { width: number; height: number; mobile: boolean };
  fill: { fields: Record<string, string>; coverNote?: string; answers?: { question: string; answer: string }[] };
  resume?: { kind: "file"; name: string; mimeType: string; base64: string } | { kind: "html"; name: string; html: string };
};

export const tailoredResumeFile = (resume: string, name: string, style?: ResumeStyle | null): NonNullable<LiveRequest["resume"]> => ({
  kind: "html",
  name: `${name.replace(/[^\w .-]+/g, " ").trim().slice(0, 80) || "Resume"}.pdf`,
  html: resumeHtml(resume, name, style),
});

/** Ask the Live Apply service for a session. */
export async function openLiveSession(liveUrl: string, secret: string, req: LiveRequest, fetchImpl: typeof fetch = fetch): Promise<{ id: string; token: string; expiresAt: string }> {
  const res = await fetchImpl(`${liveUrl.replace(/\/$/, "")}/sessions`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${secret}` },
    body: JSON.stringify(req),
    signal: AbortSignal.timeout(90_000), // a sleeping free instance takes about a minute to wake
  });
  if (res.status === 429) throw Object.assign(new Error("busy"), { code: "busy" });
  if (!res.ok) throw new Error(`Live service ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return (await res.json()) as { id: string; token: string; expiresAt: string };
}

/** Render print-ready resume HTML to a PDF on the live service. */
export async function renderPdf(liveUrl: string, secret: string, html: string, fetchImpl: typeof fetch = fetch): Promise<Uint8Array> {
  const res = await fetchImpl(`${liveUrl.replace(/\/$/, "")}/pdf`, {
    method: "POST",
    headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
    body: JSON.stringify({ html }),
    signal: AbortSignal.timeout(90_000),
  });
  if (!res.ok) throw new Error(`pdf ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}
