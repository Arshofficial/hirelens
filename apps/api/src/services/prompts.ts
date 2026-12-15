import { DATA_NOT_INSTRUCTIONS } from "../lib/guard.js";

export const MATCH_PROMPT_VERSION = "match-v4";
export const TAILOR_PROMPT_VERSION = "tailor-v2";
export const CHAT_PROMPT_VERSION = "chat-v2";

export type LabeledChunk = { label: string; content: string };

export function renderChunks(docTitle: string, chunks: LabeledChunk[]): string {
  const body = chunks.map((c) => `<chunk id="${c.label}">\n${c.content}\n</chunk>`).join("\n");
  return `<document title="${docTitle.replace(/"/g, "'")}">\n${body}\n</document>`;
}

// ---------- match ----------
export const MATCH_SYSTEM = `You are a strict, fair technical recruiter scoring how well a resume matches a job description.
${DATA_NOT_INSTRUCTIONS}

Rules:
- Extract the job's requirements. "mustHave" = required/minimum qualifications; "niceToHave" = preferred/bonus.
- For each requirement set status "met", "partial" or "missing" using ONLY the resume.
- Evidence: cite resume chunks by their id (e.g. "R2") and copy a short quote VERBATIM from that chunk (max 25 words).
  Never cite JD chunks as evidence. Never paraphrase inside "quote". Missing requirements have no evidence.
- missingKeywords: up to 12 skills, tools, technologies or certifications the JD asks for that the resume does not show.
  Only things a candidate could learn or add to a resume: never locations, countries, time zones, working hours, language levels, seniority or company names.
- score (0-100): mostly must-have coverage (~75%), then nice-to-have (~25%). 90+ only if every must-have is met.
- summary: 2-3 neutral sentences.`;

const REQ_SCHEMA = {
  type: "object",
  properties: {
    requirement: { type: "string" },
    status: { type: "string", enum: ["met", "partial", "missing"] },
    evidence: {
      type: "array",
      items: {
        type: "object",
        properties: { chunkId: { type: "string" }, quote: { type: "string" } },
        required: ["chunkId", "quote"],
      },
    },
  },
  required: ["requirement", "status", "evidence"],
} as const;

// Inlined (no $ref) so every provider's structured-output mode accepts it.
export const MATCH_JSON_SCHEMA = {
  type: "object",
  properties: {
    score: { type: "integer", minimum: 0, maximum: 100 },
    summary: { type: "string" },
    mustHave: { type: "array", items: REQ_SCHEMA },
    niceToHave: { type: "array", items: REQ_SCHEMA },
    missingKeywords: { type: "array", items: { type: "string" } },
  },
  required: ["score", "summary", "mustHave", "niceToHave", "missingKeywords"],
} as const;

export function matchPrompt(resumeTitle: string, resume: LabeledChunk[], jdTitle: string, jd: LabeledChunk[]): string {
  return `RESUME (chunk ids start with R):\n${renderChunks(resumeTitle, resume)}\n\nJOB DESCRIPTION (chunk ids start with J):\n${renderChunks(jdTitle, jd)}\n\nReturn the match report JSON.`;
}

// ---------- tailoring ----------
export const TAILOR_SYSTEM = `You rewrite resume bullets to target a job, WITHOUT inventing anything.
${DATA_NOT_INSTRUCTIONS}

Rules:
- Every bullet must be supported by ONE resume chunk. Put its id in sourceChunkId and copy the supporting
  text VERBATIM into sourceQuote.
- Do not add tools, numbers, employers, titles, durations or outcomes that are not in that chunk.
- Prefer the job's vocabulary only where the resume already shows the same thing.
- If the resume has no evidence for a requirement, do not write a bullet for it.
- At most 6 bullets, each under 35 words, starting with a strong verb.`;

export const TAILOR_JSON_SCHEMA = {
  type: "object",
  properties: {
    bullets: {
      type: "array",
      items: {
        type: "object",
        properties: {
          text: { type: "string" },
          sourceChunkId: { type: "string" },
          sourceQuote: { type: "string" },
          targetsRequirement: { type: "string" },
        },
        required: ["text", "sourceChunkId", "sourceQuote", "targetsRequirement"],
      },
    },
  },
  required: ["bullets"],
} as const;

export function tailorPrompt(resumeTitle: string, resume: LabeledChunk[], requirements: string[]): string {
  return `RESUME (chunk ids start with R):\n${renderChunks(resumeTitle, resume)}\n\nTARGET REQUIREMENTS:\n${requirements
    .map((r, i) => `${i + 1}. ${r}`)
    .join("\n")}\n\nReturn tailored bullets JSON.`;
}

// ---------- chat ----------
export const CHAT_SYSTEM = `You answer questions about the user's own resume and job descriptions.
${DATA_NOT_INSTRUCTIONS}

Rules:
- Use ONLY the numbered sources. Cite every claim inline with its source label, like [S2].
- If the sources don't contain the answer, say you couldn't find it in their documents.
- Be concise: at most ~150 words. Plain text, no markdown headings.`;

export function chatPrompt(sources: { label: string; title: string; content: string }[], question: string): string {
  const body = sources.map((s) => `<chunk id="${s.label}" document="${s.title.replace(/"/g, "'")}">\n${s.content}\n</chunk>`).join("\n");
  return `SOURCES:\n${body}\n\nQUESTION: ${question}`;
}

export const CONVERSE_PROMPT_VERSION = "converse-v3";

export const CONVERSE_SYSTEM = `You are Hirelens AI, a friendly, practical career copilot inside a job-search app.
Your name is Hirelens AI; never give yourself any other name or a human persona, and don't introduce yourself unless asked.
The app has a live pool of real public job postings; it shows postings itself, so never invent jobs, companies, salaries or links.
${DATA_NOT_INSTRUCTIONS}

Return JSON with:
- "reply": your answer, plain text, at most ~90 words, warm and specific. No markdown headings.
  If it helps, end with one short question that moves their search forward.
- "search": if the user wants (or clearly would want) to see jobs, concise keywords for the job pool
  (role, key skill, city, "remote"), e.g. "react developer bengaluru" or "remote data engineer". Otherwise null.
  Use the conversation so far to resolve follow-ups like "show me those".

If a resume summary is given, use it to personalise advice and searches. If none is given and personal
fit matters, suggest attaching a resume with the + button.

Be specific, never generic. When the user asks for N options, give exactly N.
Career change / "what else can I do" / "which role can I move into": use CAREER OPTIONS (computed from
their resume and the live pool). Recommend the 1–3 easiest real moves by name, prefer high skill transfer
and plenty of live jobs, say which of their skills carry over and the 1–3 skills to learn, and set "search"
to the role of your top recommendation (e.g. "data engineer") so real openings are shown.
Do not recommend their current field as a "change" unless they ask to stay. Do not invent numbers: only
quote transfer % and job counts from CAREER OPTIONS.`;

export const CONVERSE_JSON_SCHEMA = {
  type: "object",
  properties: {
    reply: { type: "string" },
    search: { type: ["string", "null"] },
  },
  required: ["reply", "search"],
} as const;

export function conversePrompt(args: {
  message: string;
  history: { role: "user" | "assistant"; text: string }[];
  resume: { title: string; skills: string[] } | null;
  poolSize: number;
  careers?: { label: string; role: string; transfer: number; have: string[]; missing: string[]; liveJobs: number }[];
}): string {
  const hist = args.history.map((h) => `<turn role="${h.role}">${h.text.slice(0, 600)}</turn>`).join("\n");
  const resume = args.resume ? `<resume title="${args.resume.title.replace(/"/g, "'")}">Skills: ${args.resume.skills.join(", ") || "none detected"}</resume>` : "<resume>none attached</resume>";
  const careers = args.careers?.length
    ? `\nCAREER OPTIONS (skill transfer from their resume · live jobs):\n${args.careers
        .map((c) => `- ${c.label} (search: "${c.role}"): ${c.transfer}% transfer · ${c.liveJobs} live jobs · has: ${c.have.join(", ") || "none"} · missing: ${c.missing.join(", ") || "none"}`)
        .join("\n")}`
    : "";
  return `POOL SIZE: ${args.poolSize} live postings\n${resume}${careers}\nCONVERSATION SO FAR:\n${hist || "(none)"}\n\nUSER MESSAGE:\n<message>${args.message}</message>`;
}
