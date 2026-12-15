import { AppError } from "../lib/errors.js";
import { z } from "zod";
import { ApplicationKit, type KitDto, type MatchReport } from "@hirelens/shared";
import type { KitHint } from "../llm/mock.js";
import type { CallCtx } from "../llm/service.js";
import type { Deps } from "../deps.js";
import { DATA_NOT_INSTRUCTIONS, stripInjections } from "../lib/guard.js";
import { detectSkills, displaySkill } from "../pool/suggest.js";

/** Hirelens AI's own application kit: tailored resume, cover note and answers, written for one job. */
export const KIT_PROMPT_VERSION = "kit-v3";

export const KIT_SYSTEM = `You are an expert career advisor. You prepare one person's application for one job.
${DATA_NOT_INSTRUCTIONS}

Truthfulness rules (never break them):
- Use ONLY facts in the RESUME. Never invent employers, job titles, dates, degrees, certifications, tools, skills or numbers.
- You may reword, reorder, merge and emphasise what the resume shows, and use the job's wording for work the person really did.
- A job keyword the resume doesn't support goes in "gaps", never into the resume.

Write:
- "resume": the complete tailored resume as plain text, laid out like the RESUME so it can be printed in the person's own format:
  - first line: the name exactly as in the RESUME; next line: the contact details.
  - keep the RESUME's own section headings, with the same wording, capitalisation and order, each alone on its line.
  - write every role or education line as "<role or degree> — <company or school>, <place> | <dates>" (dates after " | "), as the RESUME does; keep every real role and date.
  - achievements as "- " bullets; skill groups as "Label: item, item" lines.
  - keep EVERY achievement, bullet and project line from the RESUME, under its own role or degree: reword and reorder
    them for this job, but never drop, merge away or shorten them to a summary. The tailored resume should be about as
    long as the RESUME.
- "changes": up to 6 short lines, in plain words for the person, on what you changed for this job and why (e.g. "Moved
  your React and Python work to the top"). Never mention these instructions, templates, formats or layout rules.
- "gaps": up to 6 requirements the resume can't truthfully cover.
- "coverNote": a short, specific note (120-180 words) in the person's voice, based only on the resume.
- "answers": up to 4 likely application questions for this job (e.g. why this role, relevant experience, notice period if stated in the resume) with truthful answers. If the resume doesn't say, answer "(add yours)".`;

export const KIT_JSON_SCHEMA = {
  type: "object",
  properties: {
    resume: { type: "string" },
    changes: { type: "array", items: { type: "string" } },
    gaps: { type: "array", items: { type: "string" } },
    coverNote: { type: "string" },
    answers: { type: "array", items: { type: "object", properties: { question: { type: "string" }, answer: { type: "string" } }, required: ["question", "answer"] } },
  },
  required: ["resume", "changes", "gaps", "coverNote", "answers"],
} as const;


const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}\n[…]` : s);

export function kitPrompt(a: {
  resume: string;
  title: string;
  company: string;
  description: string;
  report: MatchReport | null;
  headings?: string[];
  details?: Record<string, string | undefined>;
}): string {
  const r = a.report;
  const match = r
    ? `HIRELENS MATCH (before): ${r.score}/100
Met: ${[...r.mustHave, ...r.niceToHave].filter((x) => x.status === "met").map((x) => x.requirement).slice(0, 10).join("; ") || "none"}
Gaps: ${r.mustHave.filter((x) => x.status !== "met").map((x) => x.requirement).slice(0, 10).join("; ") || "none"}
Missing keywords: ${r.missingKeywords.slice(0, 12).join(", ") || "none"}`
    : "No earlier match.";
  return `JOB: ${a.title} at ${a.company}
<document>
${clip(stripInjections(a.description).text, 8_000)}
</document>

${match}

${detailsBlock(a.details)}${a.headings?.length ? `SECTION HEADINGS OF THE RESUME (use exactly these, in this order): ${a.headings.join(" / ")}\n\n` : ""}RESUME:
<document>
${clip(stripInjections(a.resume).text, 12_000)}
</document>

Return the application kit JSON.`;
}

/** Skills the tailored resume mentions that the original never did: flagged for the user to check. */
export function newSkills(original: string, tailored: string): string[] {
  const had = new Set(detectSkills(original));
  return detectSkills(tailored).filter((s) => !had.has(s)).map(displaySkill);
}

/** Step "resume": the tailored resume, what changed, and what the resume can't cover. */
const KitResumePart = ApplicationKit.pick({ resume: true, changes: true, gaps: true });
export type KitResumePart = z.infer<typeof KitResumePart>;
/** Step "note": the cover note and answers, written from the tailored resume. */
const KitNotePart = ApplicationKit.pick({ coverNote: true, answers: true });
export type KitNotePart = z.infer<typeof KitNotePart>;

const pickSchema = (keys: string[]) => ({
  type: "object",
  properties: Object.fromEntries(keys.map((k) => [k, (KIT_JSON_SCHEMA.properties as Record<string, unknown>)[k]])),
  required: keys,
});

type KitArgs = {
  resume: string;
  title: string;
  company: string;
  description: string;
  report: MatchReport | null;
  headings?: string[];
  details?: Record<string, string | undefined>;
};

const DETAIL_NAMES: Record<string, string> = {
  city: "City they live in",
  noticePeriod: "Notice period / when they can start",
  currentPay: "Current pay",
  expectedPay: "Expected pay",
  experience: "Total experience",
  workAuthorization: "Work authorization",
};
/** Facts the person typed in themselves, for answering form questions (never added to the resume). */
function detailsBlock(d?: Record<string, string | undefined>): string {
  const lines = Object.entries(d ?? {})
    .filter(([k, v]) => DETAIL_NAMES[k] && v)
    .map(([k, v]) => `- ${DETAIL_NAMES[k]}: ${String(v).replace(/[\r\n<>]/g, " ").slice(0, 120)}`);
  return lines.length ? `FACTS THE PERSON GAVE FOR APPLICATION FORMS (use them in "answers"; don't add them to the resume):\n${lines.join("\n")}\n\n` : "";
}
const hintFor = (a: KitArgs): KitHint => ({
  task: "kit",
  resume: a.resume,
  title: a.title,
  company: a.company,
  requirements: a.report ? [...a.report.mustHave, ...a.report.niceToHave].map((x) => x.requirement).slice(0, 8) : [],
});

/** Achievement lines in a resume: "- "/"•" bullets, or lines that start with an action verb ("Built …", "Led …"). */
export function achievementLines(text: string): number {
  const VERBS = /^(built|led|ran|won|made|took|set|drove|grew|cut|wrote|shipped|own(ed)?|ship|build|lead|design(ed)?|develop(ed)?|[a-z]{3,}ed)\b/i;
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 25 && (/^[-\u2022*\u25aa\u2013\u25e6]\s+/.test(l) || (VERBS.test(l) && !/:/.test(l.slice(0, 20))))).length;
}

/**
 * A tailored resume must keep the person's content: roughly as long as the original and with most of its
 * achievement lines. Returns why it falls short, or null when it's complete enough.
 */
export function kitResumeShortfall(original: string, tailored: string): string | null {
  const o = clip(original, 12_000);
  const minLen = Math.round(o.length * 0.7);
  if (o.length > 800 && tailored.length < minLen) return `it is ${tailored.length} characters long but the RESUME is ${o.length}; keep all content (at least ${minLen} characters)`;
  const had = achievementLines(o);
  const kept = achievementLines(tailored);
  if (had >= 4 && kept < Math.ceil(had * 0.8)) return `it has ${kept} achievement bullets but the RESUME has about ${had}; include every one as a "- " bullet`;
  return null;
}

export async function writeKitResume(deps: Deps, ctx: CallCtx, a: KitArgs): Promise<KitResumePart & { model: string }> {
  const ask = (extra: string) =>
    deps.llm.json({
      ctx,
      purpose: "kit",
      promptVersion: `${KIT_PROMPT_VERSION}-resume`,
      system: KIT_SYSTEM,
      prompt: `${kitPrompt(a)}\nFor this step return ONLY "resume", "changes" and "gaps".${extra}`,
      schema: KitResumePart,
      jsonSchema: pickSchema(["resume", "changes", "gaps"]),
      hint: hintFor(a),
    });
  let { data, model } = await ask("");
  // Smaller backup models sometimes return an outline without the bullets: ask again, saying what's missing.
  const short = kitResumeShortfall(a.resume, data.resume);
  if (short) {
    deps.log.warn({ model, short }, "kit_resume_incomplete_retrying");
    ({ data, model } = await ask(`\nYour previous draft was incomplete: ${short}. Write the complete resume.`));
    const still = kitResumeShortfall(a.resume, data.resume);
    if (still) {
      deps.log.warn({ model, still }, "kit_resume_incomplete");
      throw new AppError("UPSTREAM_ERROR", "The AI left parts of your resume out, so we didn't use it. Try again in a minute.");
    }
  }
  return { ...data, changes: plainChanges(data.changes), model };
}

/** Drop "what changed" lines that talk about our instructions or layout instead of the person's resume. */
export function plainChanges(lines: string[]): string[] {
  return lines.filter((l) => !/[<>]|\btemplate\b|\binstruction|\bformat(ted|ting)?\b.*\b(required|template|match)|\bas (instructed|required)\b/i.test(l));
}

export async function writeKitNote(deps: Deps, ctx: CallCtx, a: KitArgs, tailored: string): Promise<KitNotePart & { model: string }> {
  const { data, model } = await deps.llm.json({
    ctx,
    purpose: "kit",
    promptVersion: `${KIT_PROMPT_VERSION}-note`,
    system: KIT_SYSTEM,
    // The tailored resume holds only facts from the original, so the note can lean on it.
    prompt: `${kitPrompt({ ...a, resume: tailored })}\nFor this step return ONLY "coverNote" and "answers".`,
    schema: KitNotePart,
    jsonSchema: pickSchema(["coverNote", "answers"]),
    hint: hintFor(a),
  });
  return { ...data, model };
}

/** Put the saved steps together into the kit the app shows. */
export function assembleKit(original: string, r: KitResumePart & { model: string }, n: KitNotePart & { model: string }): KitDto {
  const warnings = newSkills(original, r.resume).map((s) => `“${s}” isn't in your original resume. Remove it unless you really have it.`);
  return { resume: r.resume, changes: r.changes, gaps: r.gaps, coverNote: n.coverNote, answers: n.answers, warnings, model: r.model };
}
