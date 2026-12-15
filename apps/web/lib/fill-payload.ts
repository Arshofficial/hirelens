import { detailForQuestion, type ApplicationDto, type ApplyDetails, type KitDto } from "@hirelens/shared";

/**
 * What the "Fill with Hirelens AI" bookmark reads from the clipboard: contact details from the tailored resume,
 * the cover note and the answers. Marked so the bookmark only acts on Hirelens AI data.
 */
export function fillPayload(app: ApplicationDto, kit: KitDto, details: ApplyDetails = {}): string {
  const text = kit.resume;
  const email = text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0];
  const phone = text.match(/(?:\+\d{1,3}[\s-]?)?(?:\(\d{2,4}\)[\s-]?)?\d[\d\s-]{7,13}\d/)?.[0]?.replace(/\s+/g, " ").trim();
  const url = (re: RegExp) => {
    const m = text.match(re)?.[0];
    return m ? (m.startsWith("http") ? m : `https://${m}`) : undefined;
  };
  const first = text.split("\n").map((l) => l.trim()).find(Boolean) ?? "";
  const nameOk = /^[\p{L}][\p{L} .'-]{1,60}$/u.test(first) && first.split(/\s+/).length <= 5;
  const parts = nameOk ? first.split(/\s+/).map((w) => (w === w.toUpperCase() ? w[0] + w.slice(1).toLowerCase() : w)) : [];
  const fields: Record<string, string | undefined> = {
    fullName: parts.join(" ") || undefined,
    firstName: parts[0],
    lastName: parts.length > 1 ? parts[parts.length - 1] : undefined,
    email,
    phone: phone && phone.replace(/\D/g, "").length >= 10 ? phone : undefined,
    linkedin: url(/(?:https?:\/\/)?(?:[a-z]{2,3}\.)?linkedin\.com\/in\/[A-Za-z0-9_%-]+/i),
    github: url(/(?:https?:\/\/)?github\.com\/[A-Za-z0-9_-]+/i),
  };
  Object.assign(fields, details); // the person's own: city, notice period, pay, experience, work rights
  for (const k of Object.keys(fields)) if (!fields[k]) delete fields[k];
  return JSON.stringify({ hirelens: 1, job: `${app.role} · ${app.company}`, fields, coverNote: kit.coverNote, answers: withDetails(kit.answers, details) });
}

/** "What changed" lines in plain words (older kits sometimes described our layout rules instead). */
export function plainChanges(lines: string[]): string[] {
  return lines.filter((l) => !/[<>]|\btemplate\b|\binstruction|\bformat(ted|ting)?\b.*\b(required|template|match)|\bas (instructed|required)\b/i.test(l));
}

/** Answers the AI left as "(add yours)" take the person's own detail when the question is about it. */
export function withDetails(answers: KitDto["answers"], details: ApplyDetails): KitDto["answers"] {
  return answers.map((a) => {
    if (!/\(add yours\)/i.test(a.answer)) return a;
    const k = detailForQuestion(a.question);
    return k && details[k] ? { ...a, answer: details[k]! } : a;
  });
}
