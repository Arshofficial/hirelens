import { z } from "zod";

// ---------- one typed error format ----------
export const ErrorCode = z.enum([
  "BAD_REQUEST",
  "UNAUTHORIZED",
  "FORBIDDEN",
  "NOT_FOUND",
  "CONFLICT",
  "RATE_LIMITED",
  "BUDGET_EXCEEDED",
  "DEMO_READ_ONLY",
  "PAYLOAD_TOO_LARGE",
  "UNSUPPORTED_MEDIA",
  "UPSTREAM_ERROR",
  "INTERNAL",
  "PAYMENT_REQUIRED",
]);
export type ErrorCode = z.infer<typeof ErrorCode>;

export const ApiErrorBody = z.object({
  error: z.object({
    code: ErrorCode,
    message: z.string(),
    requestId: z.string(),
    details: z.unknown().optional(),
  }),
});
export type ApiErrorBody = z.infer<typeof ApiErrorBody>;

// ---------- inputs ----------
export const Uuid = z.uuid();

export const CreateJdInput = z
  .object({
    kind: z.literal("jd"),
    title: z.string().trim().min(1).max(200),
    text: z.string().trim().min(40).max(30_000).optional(),
    url: z.url().max(2_000).optional(),
  })
  .refine((v) => Boolean(v.text) !== Boolean(v.url), {
    message: "Provide exactly one of text or url",
  });
export type CreateJdInput = z.infer<typeof CreateJdInput>;

export const UploadResumeFields = z.object({
  kind: z.literal("resume"),
  title: z.string().trim().min(1).max(200),
});

export const CreateMatchInput = z.object({ resumeId: Uuid, jdId: Uuid });
export type CreateMatchInput = z.infer<typeof CreateMatchInput>;

export const ChatInput = z.object({
  message: z.string().trim().min(1).max(2_000),
  /** Resume the user picked in the chat; used for "jobs for my resume" and posting matches. */
  resumeId: Uuid.optional(),
  threadId: Uuid.optional(),
  documentIds: z.array(Uuid).max(10).optional(),
  /** The last few turns of this conversation, so follow-ups ("show me those") make sense. */
  history: z
    .array(z.object({ role: z.enum(["user", "assistant"]), text: z.string().max(2_000) }))
    .max(8)
    .optional(),
});
export type ChatInput = z.infer<typeof ChatInput>;

/** A saved conversation (messages are the web app's own message objects). */
export const SaveChatInput = z.object({
  title: z.string().trim().min(1).max(200),
  messages: z.array(z.record(z.string(), z.unknown())).max(80),
});
export type SaveChatInput = z.infer<typeof SaveChatInput>;
export type ChatSummaryDto = { id: string; title: string; updatedAt: string };

export const ApplicationStatus = z.enum([
  "preparing",
  "analysed",
  "applied",
  "interviewing",
  "offer",
  "rejected",
  "withdrawn",
  "failed",
]);
export type ApplicationStatus = z.infer<typeof ApplicationStatus>;
/** How each status reads in the tracker. */
export const STATUS_LABEL: Record<ApplicationStatus, string> = {
  preparing: "Kit ready",
  analysed: "Analysed",
  applied: "Applied",
  interviewing: "Interviewing",
  offer: "Offer",
  rejected: "Rejected",
  withdrawn: "Withdrawn",
  failed: "Couldn't apply",
};

export const CreateApplicationInput = z.object({
  reportId: Uuid,
  company: z.string().trim().min(1).max(120),
  role: z.string().trim().min(1).max(120),
});
export const UpdateApplicationInput = z
  .object({
    status: ApplicationStatus.optional(),
    notes: z.string().max(2_000).optional(),
  })
  .refine((v) => v.status !== undefined || v.notes !== undefined, {
    message: "Nothing to update",
  });

export const AiProvider = z.enum(["anthropic", "openai"]);
export type AiProvider = z.infer<typeof AiProvider>;
export const AiDevice = z.enum(["computer", "phone"]);
export type AiDevice = z.infer<typeof AiDevice>;
export const StartApplyAiInput = z.object({ postingId: Uuid, resumeId: Uuid, provider: AiProvider, device: AiDevice });
export const ConfirmApplyAiInput = z.object({ applicationId: Uuid.optional(), text: z.string().trim().min(1).max(20_000) });
export const TailoredResumeInput = z.object({ text: z.string().trim().min(200, "Paste the whole tailored resume (at least a few lines).").max(30_000) });

/** Referral codes look like HLR-7K2QM9. Accepts any case, spaces, and the code with or without "HLR-". */
export function normalizeReferralCode(raw: string): string | null {
  const t = raw.trim().toUpperCase().replace(/\s+/g, "").replace(/^HLR-?/, "");
  return /^[2-9A-HJKMNP-Z]{6}$/.test(t) ? `HLR-${t}` : null;
}
export const ApplicationKit = z.object({
  resume: z.string().min(50).max(14_000),
  changes: z.array(z.string().min(2).max(300)).max(8),
  gaps: z.array(z.string().min(2).max(300)).max(8),
  coverNote: z.string().min(20).max(2_000),
  answers: z.array(z.object({ question: z.string().min(3).max(200), answer: z.string().min(2).max(1_200) })).max(6),
});
export type ApplicationKit = z.infer<typeof ApplicationKit>;
export const KitInput = z.object({
  postingId: Uuid,
  resumeId: Uuid,
  refresh: z.boolean().optional(),
  /** Do only the next unfinished step and report progress (the app calls this until the kit is ready). */
  step: z.boolean().optional(),
});
/** Steps of preparing an application kit, in order. Finished steps are saved and never redone. */
export const KIT_STEPS = ["job", "resume", "note", "fit"] as const;
export type KitStep = (typeof KIT_STEPS)[number];
export type KitProgressDto = { done: KitStep[]; next: KitStep | null };
export type KitDto = ApplicationKit & {
  /** Skills that appear in the tailored resume but not in the original: shown to the user to check. */
  warnings: string[];
  model: string;
  /** How the user's uploaded resume looks; the tailored resume is drawn the same way. */
  style?: ResumeStyle | null;
};

export const DeleteAccountInput = z.object({ confirm: z.string().trim().min(3).max(320) });
export const ClaimReferralInput = z.object({ code: z.string().trim().min(1).max(40) });

export const MetricsQuery = z.object({
  days: z.coerce.number().int().min(1).max(90).default(14),
  scope: z.enum(["me", "global"]).default("me"),
});

export const IdParam = z.object({ id: Uuid });

// ---------- job pool ----------
export const JOB_CODE_RE = /\bHL-[A-Z0-9]{7}\b/i;

export const PostingSearchQuery = z.object({
  q: z.string().trim().max(200).optional(),
  remote: z.enum(["true", "false"]).transform((v) => v === "true").optional(),
  limit: z.coerce.number().int().min(1).max(50).default(12),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
  /** Rank jobs outside the user's country on fit alone (default: jobs they can take come first). */
  abroad: z.enum(["true", "false"]).transform((v) => v === "true").optional(),
});

export const MatchPostingInput = z.object({ resumeId: Uuid });
export const PostingsForResumeInput = z.object({
  resumeId: Uuid,
  limit: z.coerce.number().int().min(1).max(100).default(10),
  includeAbroad: z.boolean().optional(),
});

/** Where the user can work from, and how we know. */
/** A personalised quick action under the chat box (depends on the user's resume, location, match quality and history). */
export type SuggestionActionDto = {
  key: string;
  label: string;
  /** Sent as a chat message when picked; empty for client-side actions (e.g. upload). */
  query: string;
  kind: "search" | "upload";
  tone?: "primary" | "abroad" | "remote" | "improve" | "recent";
  hint?: string;
};

export type HomeDto = { code: string; name: string; from: "choice" | "resume" | "timezone" };
export type EligibilityDto = {
  /** local: in the user's country · remote: open to them · remote_restricted / abroad: not without relocating · unknown */
  status: "local" | "remote" | "remote_restricted" | "abroad" | "unknown";
  eligible: boolean;
  label: string;
};

export type PostingDto = {
  id: string;
  jobCode: string;
  source: string;
  title: string;
  company: string;
  location: string;
  remote: boolean;
  url: string;
  tags: string[];
  postedAt: string | null;
  snippet: string;
  /** Cosine similarity to the resume (0–1), only for resume-based search. Not the match score. */
  similarity?: number;
  /** Resume skills found in this posting (resume-based search only). */
  matchedSkills?: string[];
  /** 0–100 fit for ranking resume-based search: skill overlap + semantic similarity. Not the LLM match score. */
  fit?: number;
  /** Can the user take this job from their country? Present when their location is known. */
  eligibility?: EligibilityDto;
};

export type PostingDetailDto = PostingDto & { description: string };

export type PoolStatsDto = {
  total: number;
  embedded: number;
  addedLast24h: number;
  newestPostedAt: string | null;
  sources: { source: string; postings: number; lastRunAt: string | null; lastError: string | null; backfillPage: number; backfillDone: boolean }[];
  recentRuns: { source: string; mode: string; page: number | null; fetched: number; inserted: number; ok: boolean; createdAt: string }[];
};

// ---------- LLM structured outputs ----------
export const Evidence = z.object({
  chunkId: z.string().min(1),
  quote: z.string().min(3).max(400),
});
export type Evidence = z.infer<typeof Evidence>;

export const Requirement = z.object({
  requirement: z.string().min(2).max(300),
  status: z.enum(["met", "partial", "missing"]),
  evidence: z.array(Evidence).max(4),
});
export type Requirement = z.infer<typeof Requirement>;

export const MatchReport = z.object({
  score: z.number().int().min(0).max(100),
  summary: z.string().min(1).max(800),
  mustHave: z.array(Requirement).max(25),
  niceToHave: z.array(Requirement).max(25),
  missingKeywords: z.array(z.string().min(1).max(60)).max(30),
});
export type MatchReport = z.infer<typeof MatchReport>;

export const TailorBullet = z.object({
  text: z.string().min(10).max(300),
  sourceChunkId: z.string().min(1),
  sourceQuote: z.string().min(3).max(400),
  targetsRequirement: z.string().max(300),
});
export type TailorBullet = z.infer<typeof TailorBullet>;

export const TailorOutput = z.object({
  bullets: z.array(TailorBullet).max(10),
});
export type TailorOutput = z.infer<typeof TailorOutput>;

// ---------- responses (what the UI reads) ----------
export type DocumentDto = {
  id: string;
  kind: "resume" | "jd";
  title: string;
  source: "upload" | "paste" | "url";
  status: "pending" | "ready" | "failed";
  error: string | null;
  injectionFlags: number;
  isDemo: boolean;
  createdAt: string;
  /** Saved jobs: the pool posting it came from. */
  postingId?: string | null;
};

export type JobDto = {
  id: string;
  type: "ingest" | "match";
  status: "queued" | "running" | "succeeded" | "failed" | "dead";
  attempts: number;
  lastError: string | null;
  result: Record<string, unknown> | null;
};

export type CitedChunk = { chunkId: string; documentId: string; documentTitle: string; ord: number; content: string };

export type MatchReportDto = {
  id: string;
  resumeId: string;
  jdId: string;
  resumeTitle: string;
  jdTitle: string;
  score: number;
  report: MatchReport;
  citations: { total: number; valid: number };
  chunks: CitedChunk[];
  model: string;
  createdAt: string;
};

export type TailorResultDto = {
  id: string;
  bullets: (TailorBullet & { chunk: CitedChunk })[];
  refused: { text: string; reason: string }[];
};

export type ApplicationDto = {
  id: string;
  company: string;
  role: string;
  status: ApplicationStatus;
  score: number | null;
  reportId: string | null;
  /** The original resume this application used (Apply with AI). */
  resumeId: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
  /** "ai" = added through Apply with AI. */
  via: "manual" | "ai";
  provider: AiProvider | null;
  postingId: string | null;
  jobCode: string | null;
  jobUrl: string | null;
  /** The user's AI's own estimate for the tailored resume (not verified by Hirelens AI). */
  aiEstimate: number | null;
  /** Hirelens AI's own score for the tailored resume, once re-scored. */
  tailoredScore: number | null;
  tailoredReportId: string | null;
  /** A tailored resume was pasted back for re-scoring. */
  tailored: boolean;
  /** True while that tailored resume is being re-scored. */
  rescoring: boolean;
  appliedAt: string | null;
  /** Waiting in the user's Claude queue (Hirelens AI connector). */
  queuedAt: string | null;
  hasKit: boolean;
};

export type ReferralMeDto = {
  code: string;
  /** People who signed up with this code. */
  referred: number;
  /** Referred people who became paying users (counts once paid plans launch). */
  paidConversions: number;
  /** The code this user signed up with, if any. */
  referredBy: string | null;
  /** Earned from referred people's first payments, in paise. */
  earnings: { pending: number; paid: number; currency: "INR" };
  rules: { sharePct: number; minPayoutInr: number; paidPlansLive: boolean; firstPaymentOnly: boolean };
};

export type ConnectorClient = "claude" | "chatgpt";
export const CONNECTOR_CLIENTS: ConnectorClient[] = ["claude", "chatgpt"];
export type ConnectorLinkDto = { connected: boolean; createdAt: string | null; lastUsedAt: string | null };
/** Top-level fields describe the Claude link (kept for older clients); `clients` has one entry per AI app. */
export type ConnectorStatusDto = ConnectorLinkDto & { clients?: Record<ConnectorClient, ConnectorLinkDto> };

export type StartApplyAiDto = { application: ApplicationDto; code: string; prompt: string; openUrl: string; appUrl: string };

export type MetricsDto = {
  scope: "me" | "global";
  days: number;
  totals: {
    calls: number;
    inputTokens: number;
    outputTokens: number;
    costUsd: number;
    cacheHitRate: number | null;
    p50LatencyMs: number | null;
    p95LatencyMs: number | null;
    failedCalls: number;
    failedJobs: number;
    deadJobs: number;
    analyses: number;
    costPerAnalysisUsd: number | null;
  };
  daily: { day: string; calls: number; tokens: number; costUsd: number; p95LatencyMs: number | null }[];
  evals: {
    createdAt: string;
    model: string;
    nCases: number;
    scoreAgreement: number | null;
    citationValidity: number | null;
    hallucinatedBulletRate: number | null;
    passed: boolean;
  }[];
};

export type MeDto = {
  userId: string;
  demo: boolean;
  isAdmin: boolean;
  budget: { dailyTokens: number; usedToday: number };
  /** Where the user works from (their choice, resume or device time zone); null if unknown. */
  home: HomeDto | null;
  /** Operational warnings, sent to admins only (e.g. the Terabox session expired). */
  adminAlerts?: AdminAlertDto[];
};

export type AdminAlertDto = { id: string; level: "warning" | "error"; title: string; detail: string };

export const DEMO_HEADER = "x-hirelens-demo";

/** Hirelens AI scored the tailored resume lower than the user's own: suggest applying with the original. */
export function originalScoresHigher(a: Pick<ApplicationDto, "score" | "tailoredScore">): boolean {
  return a.score !== null && a.tailoredScore !== null && a.tailoredScore < a.score;
}

/** Print-ready HTML for a plain-text resume (headings, bullets). Used for the PDF download and Live Apply. */
/**
 * How the user's uploaded resume looks, read from the file at upload: fonts, sizes, alignment, section headings,
 * bullets and dates. The tailored resume is drawn with it, so it looks like the user's own resume.
 */
export type ResumeStyle = {
  /** CSS font stack, e.g. "Arial, Helvetica, 'Liberation Sans', sans-serif". */
  font: string;
  bodyPt: number;
  /** Line spacing as a multiple of the body size. */
  lineHeight?: number;
  namePt: number;
  nameAlign: "left" | "center";
  contactAlign: "left" | "center";
  headingPt: number;
  headingBold: boolean;
  headingCaps: boolean;
  /** A line under each section heading. */
  headingRule: boolean;
  /** Role / education lines in bold. */
  entryBold: boolean;
  /** Dates pushed to the right edge of the line. */
  rightDates: boolean;
  /** "Label:" at the start of a line (e.g. "Frontend:") in bold. */
  labelBold: boolean;
  bullet: string;
  marginMm: number;
  page: "A4" | "Letter";
  /** Section headings of the original, in order. */
  headings: string[];
};

const DATE_TAIL =
  /((?:(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?\s+)?(?:19|20)\d{2}(?:\s*(?:[-\u2013\u2014]|to)\s*(?:Present|Current|Now|Till date|(?:(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?\s+)?(?:19|20)\d{2}))?(?:\s*[\u00b7|,]\s*[^|]{0,30})?)\s*$/i;

/** Split "Role — Company | Aug 2025 – Present" into the text and its dates (dates after the last " | "). */
export function splitDates(line: string): [string, string | null] {
  const i = line.lastIndexOf(" | ");
  if (i > 0) {
    const tail = line.slice(i + 3).trim();
    if (/(19|20)\d{2}|present|current/i.test(tail) && tail.length <= 45) return [line.slice(0, i).trim(), tail];
  }
  const m = line.match(DATE_TAIL);
  if (m && m.index && m.index > 8 && /[-\u2013\u2014,|]\s*$/.test(line.slice(0, m.index))) {
    return [line.slice(0, m.index).replace(/\s*[-\u2013\u2014,|]\s*$/, "").trim(), m[1]!.trim()];
  }
  return [line, null];
}

const norm = (s: string) => s.toLowerCase().replace(/&/g, "and").replace(/[^a-z]/g, "");

/** Print-ready HTML for a resume written as plain text, drawn in the style of the user's own resume when known. */
export function resumeHtml(resume: string, title: string, style?: ResumeStyle | null): string {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const st: ResumeStyle = style ?? {
    font: "-apple-system, 'Segoe UI', Roboto, Arial, sans-serif",
    bodyPt: 10.5,
    namePt: 18,
    nameAlign: "left",
    contactAlign: "left",
    headingPt: 11,
    headingBold: true,
    headingCaps: true,
    headingRule: true,
    entryBold: true,
    rightDates: true,
    labelBold: true,
    bullet: "\u2022",
    marginMm: 16,
    page: "A4",
    headings: [],
  };
  const known = new Set(st.headings.map(norm));
  const isHeading = (t: string) =>
    (known.size > 0 && known.has(norm(t)) && t.length <= 60) || (t.length < 45 && t === t.toUpperCase() && /[A-Z]{3}/.test(t) && !/[.@]/.test(t));
  const rows = resume.replace(/\r/g, "").split("\n");
  const out: string[] = [];
  let i = 0;
  while (i < rows.length && !rows[i]!.trim()) i++;
  if (i < rows.length) out.push(`<h1>${esc(rows[i]!.trim())}</h1>`), i++;
  // Contact lines: up to the first heading, bullet or blank line.
  while (i < rows.length) {
    const t = rows[i]!.trim();
    if (!t || isHeading(t) || /^[-\u2022*\u25aa\u2013]\s+/.test(t)) break;
    out.push(`<p class="contact">${esc(t)}</p>`);
    i++;
  }
  let list = false;
  const close = () => list && (out.push("</ul>"), (list = false));
  for (; i < rows.length; i++) {
    const t = rows[i]!.trim();
    if (!t) {
      close();
      continue;
    }
    if (/^[-\u2022*\u25aa\u2013\u25e6]\s+/.test(t)) {
      if (!list) out.push("<ul>"), (list = true);
      out.push(`<li>${esc(t.replace(/^[-\u2022*\u25aa\u2013\u25e6]\s+/, ""))}</li>`);
      continue;
    }
    close();
    if (isHeading(t)) {
      out.push(`<h2>${esc(t.replace(/:$/, ""))}</h2>`);
      continue;
    }
    const [text, dates] = splitDates(t);
    if (dates) {
      out.push(`<div class="entry"><span class="what">${esc(text)}</span><span class="when">${esc(dates)}</span></div>`);
      continue;
    }
    const label = t.match(/^([A-Za-z][A-Za-z &/+.-]{1,30}):\s+(.+)$/);
    if (label && st.labelBold) {
      out.push(`<p><b>${esc(label[1]!)}:</b> ${esc(label[2]!)}</p>`);
      continue;
    }
    out.push(`<p>${esc(t)}</p>`);
  }
  close();
  // CSS escape of the bullet character, e.g. \2022 for "•".
  const bullet = "\\" + (st.bullet === "-" ? "2013" : (st.bullet || "\u2022").codePointAt(0)!.toString(16));
  const css = `@page{size:${st.page};margin:${st.marginMm}mm}
html{background:#fff}body{font-family:${st.font};font-size:${st.bodyPt}pt;line-height:${st.lineHeight ?? 1.3};color:#111;margin:0 auto;max-width:${st.page === "A4" ? 210 - 2 * st.marginMm : 216 - 2 * st.marginMm}mm}
h1{font-size:${st.namePt}pt;margin:0 0 4px;text-align:${st.nameAlign};${st.headingCaps ? "letter-spacing:.02em;" : ""}}
.contact{text-align:${st.contactAlign};margin:0 0 2px;font-size:${Math.max(8, st.bodyPt - 0.5)}pt}
h2{font-size:${st.headingPt}pt;font-weight:${st.headingBold ? 700 : 600};${st.headingCaps ? "text-transform:uppercase;letter-spacing:.04em;" : ""}margin:12px 0 5px;padding-bottom:2px;${st.headingRule ? "border-bottom:1px solid #222;" : ""}}
p{margin:2px 0}ul{margin:2px 0 4px;padding-left:16px;list-style:none}li{margin:1px 0;position:relative}
li::before{content:"${bullet}";position:absolute;left:-12px}
.entry{display:flex;${st.rightDates ? "justify-content:space-between;" : ""}gap:12px;margin:6px 0 1px;${st.entryBold ? "font-weight:700;" : ""}}
.entry .when{${st.rightDates ? "white-space:nowrap;font-weight:400;" : "font-weight:400;"}}${st.rightDates ? "" : ".entry .when::before{content:'| '}"}
@media screen{body{max-width:none;padding:${st.marginMm}mm;box-sizing:border-box}}`;
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>${css}</style></head>
<body>${out.join("\n")}</body></html>`;
}

export type LiveSessionDto = { streamUrl: string; expiresAt: string; resume: "tailored" | "original" };

/** Answers a person gives once that application forms keep asking for. All optional, all their own words. */
export const ApplyDetails = z.object({
  city: z.string().trim().max(80).optional(),
  noticePeriod: z.string().trim().max(60).optional(),
  currentPay: z.string().trim().max(60).optional(),
  expectedPay: z.string().trim().max(60).optional(),
  experience: z.string().trim().max(40).optional(),
  workAuthorization: z.string().trim().max(120).optional(),
  currentCompany: z.string().trim().max(80).optional(),
  currentTitle: z.string().trim().max(80).optional(),
  /** Portfolio or personal site. */
  website: z.string().trim().max(200).optional(),
  /** Open to relocating: "Yes", "No", or the person's own words. */
  relocate: z.string().trim().max(80).optional(),
  /** Preferred way of working: remote, hybrid, on-site, or any. */
  workMode: z.string().trim().max(40).optional(),
});
export type ApplyDetails = z.infer<typeof ApplyDetails>;

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const ROLE_WORDS = /\b(developer|engineer|manager|analyst|designer|intern|lead|consultant|scientist|architect|specialist|officer|executive|associate|administrator|programmer|founder|director|head|tester|devops|sre)\b/i;

/**
 * Details that can be read straight from a resume's text, offered as suggestions the person checks at sign-up:
 * city (header line), current company and title (the role marked Present), total experience (from dated roles),
 * portfolio site. Nothing is guessed when the text doesn't say it.
 */
export function suggestDetails(text: string, now = new Date()): ApplyDetails {
  const out: ApplyDetails = {};
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  // City: a "City, Country/State" piece in the header.
  for (const l of lines.slice(0, 8)) {
    const m = l.split(/\s*[|•·]\s*/).map((p) => p.trim()).find((p) => /^[\p{Lu}][\p{L} .'-]{1,30},\s*[\p{Lu}][\p{L} .'-]{1,30}$/u.test(p) && !/@|\d/.test(p));
    if (m) {
      out.city = m;
      break;
    }
  }
  const site = text.match(/\b(?:https?:\/\/)?(?:www\.)?(?!linkedin|github)[a-z0-9-]+\.(?:dev|me|io|site|com|in|app|page)(?:\/[\w-]*)?\b/i)?.[0];
  if (site && !/@/.test(text.slice(Math.max(0, text.indexOf(site) - 40), text.indexOf(site))) && !/gmail|yahoo|outlook|hotmail/i.test(site)) out.website = site.startsWith("http") ? site : `https://${site}`;

  // Dated roles: "Mar 2022 – Present", "08/2025 - Current", "2021 – 2022".
  const mon = "(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?";
  const point = `(?:${mon}\\s*(\\d{4})|(\\d{1,2})\\/(\\d{4})|(\\d{4}))`;
  const range = new RegExp(`${point}\\s*(?:-|–|—|to)\\s*(?:(present|current|now|till date|date)|${point})`, "i");
  const toMonth = (m?: string, y?: string, mm?: string, my?: string, yo?: string): number | null => {
    if (m && y) return Number(y) * 12 + MONTHS.indexOf(m.slice(0, 3).toLowerCase());
    if (mm && my) return Number(my) * 12 + Number(mm) - 1;
    if (yo) return Number(yo) * 12;
    return null;
  };
  const spans: [number, number][] = [];
  const nowM = now.getFullYear() * 12 + now.getMonth();
  const edu = lines.findIndex((l) => /^education\b/i.test(l));
  lines.forEach((l, i) => {
    const r = l.match(range);
    if (!r) return;
    // Skip dates inside the education section.
    if (edu >= 0 && i > edu && !lines.slice(edu, i).some((x) => /^(experience|work experience|employment|professional experience)\b/i.test(x))) return;
    const a = toMonth(r[1], r[2], r[3], r[4], r[5]);
    const b = r[6] ? nowM : toMonth(r[7], r[8], r[9], r[10], r[11]);
    if (a === null || b === null || b < a || nowM - a > 50 * 12) return;
    spans.push([a, b + 1]);
    if (r[6] && !out.currentCompany) {
      const rest = l.replace(range, " ").replace(/[()]/g, " ").replace(/\s{2,}/g, " ").trim().replace(/[\s,|–—-]+$/, "");
      let parts = rest.split(/\s+(?:at|@)\s+|\s*[|·•–—,]\s*|\s+-\s+/).map((p) => p.trim()).filter((p) => p.length > 1);
      if (parts.length === 1 && lines[i + 1] && !range.test(lines[i + 1]!) && lines[i + 1]!.length < 60) parts = [parts[0]!, lines[i + 1]!.replace(/[|,].*$/, "").trim()];
      const title = parts.find((p) => ROLE_WORDS.test(p));
      const company = parts.find((p) => p !== title && !ROLE_WORDS.test(p) && !/^(remote|hybrid|on-?site)$/i.test(p));
      if (title) out.currentTitle = title.slice(0, 80);
      if (company) out.currentCompany = company.slice(0, 80);
    }
  });
  if (spans.length) {
    spans.sort((x, y) => x[0] - y[0]);
    let total = 0;
    let [cs, ce] = spans[0]!;
    for (const [s0, e0] of spans.slice(1)) {
      if (s0 <= ce) ce = Math.max(ce, e0);
      else {
        total += ce - cs;
        [cs, ce] = [s0, e0];
      }
    }
    total += ce - cs;
    const y = Math.floor(total / 12);
    const mo = total % 12;
    if (total > 0) out.experience = [y ? `${y} year${y > 1 ? "s" : ""}` : "", mo ? `${mo} month${mo > 1 ? "s" : ""}` : ""].filter(Boolean).join(" ");
  }
  return out;
}

/** Which details a likely question is about, so an answer the AI left as "(add yours)" can use the person's own. */
export function detailForQuestion(question: string): keyof ApplyDetails | null {
  const q = question.toLowerCase();
  if (/notice|availab|start date|when can you (start|join)|joining/.test(q)) return "noticePeriod";
  if (/expected|expectation|desired (salary|pay|ctc)|salary requirement/.test(q)) return "expectedPay";
  if (/current (salary|pay|ctc|compensation)|present (salary|ctc)/.test(q)) return "currentPay";
  if (/years? of experience|how many years|total experience/.test(q)) return "experience";
  if (/authori[sz]|visa|sponsor|right to work|work permit/.test(q)) return "workAuthorization";
  if (/relocat/.test(q)) return "relocate";
  if (/portfolio|personal (site|website)|website/.test(q)) return "website";
  if (/remote|hybrid|on-?site|work(ing)? (mode|arrangement|from office)/.test(q)) return "workMode";
  if (/where are you (based|located)|location|city/.test(q)) return "city";
  if (/current (company|employer|organi[sz]ation)/.test(q)) return "currentCompany";
  if (/current (job )?(title|role|designation|position)/.test(q)) return "currentTitle";
  return null;
}


// ---------- plans and payments ----------
/** Free Apply with AI kits per account before a pass is needed. */
export const FREE_KITS = 3;
export type PlanId = "month" | "year";
export type PriceRegion = "india" | "intl";
/**
 * One price worldwide: 1 a month or 6 a year in the person's currency (dollar, euro, pound).
 * Charged in rupees (paise here) until international payments are approved: ₹100 and ₹600.
 */
export const PRICES: Record<PriceRegion, Record<PlanId, number>> = {
  india: { month: 10000, year: 60000 },
  intl: { month: 10000, year: 60000 },
};
/** The headline price in the person's own currency (same everywhere): 1 / month, 6 / year. */
export const NOMINAL: Record<PlanId, number> = { month: 1, year: 6 };
const EURO = new Set(["AT", "BE", "CY", "DE", "EE", "ES", "FI", "FR", "GR", "HR", "IE", "IT", "LT", "LU", "LV", "MT", "NL", "PT", "SI", "SK"]);
/** Which currency to show the headline price in. */
export const displayCurrency = (country: string | null | undefined): "INR" | "EUR" | "GBP" | "USD" => {
  const c = String(country || "").toUpperCase();
  return c === "IN" ? "INR" : c === "GB" ? "GBP" : EURO.has(c) ? "EUR" : "USD";
};
export const PLAN_DAYS: Record<PlanId, number> = { month: 30, year: 365 };
/** Share of a referred person's first payment that the referrer earns. */
export const REFERRAL_SHARE = 0.1;
export const regionFor = (country: string | null | undefined): PriceRegion => (String(country || "").toUpperCase() === "IN" ? "india" : "intl");
export const BillingOrderInput = z.object({ plan: z.enum(["month", "year"]), country: z.string().trim().max(2).optional() });
export const BillingVerifyInput = z.object({ orderId: z.string().min(5).max(64), paymentId: z.string().min(5).max(64), signature: z.string().min(16).max(256) });
export type BillingDto = {
  /** Whether the free limit is enforced on this deployment. */
  paywall: boolean;
  freeKits: number;
  kitsUsed: number;
  pass: { plan: PlanId; validUntil: string } | null;
  region: PriceRegion;
  prices: Record<PlanId, number>;
  currency: "INR";
  /** Payments can be taken for this region now (international needs the gateway's approval). */
  payable: boolean;
  configured: boolean;
  /** Who takes the payment: Lemon Squeezy (hosted checkout, all countries) or Razorpay (India). */
  provider?: "lemonsqueezy" | "razorpay" | null;
};
export type BillingOrderDto = {
  orderId: string;
  amount: number;
  currency: string;
  keyId: string;
  plan: PlanId;
  email: string | null;
  /** Lemon Squeezy: open this hosted checkout page; the pass is added by its webhook. */
  checkoutUrl?: string;
};


// ---------- Filling resume gaps from GitHub and LinkedIn ----------
export const EXTRA_SOURCES = ["github", "linkedin"] as const;
export type ExtraSource = (typeof EXTRA_SOURCES)[number];
export const EXTRA_SECTIONS = ["Projects", "Skills", "Experience", "Certifications", "Education", "Achievements"] as const;
/** What the browser sends: public GitHub data it fetched, or the text of a LinkedIn profile PDF (read on the server). */
export const SuggestExtrasInput = z.object({ source: z.enum(EXTRA_SOURCES), text: z.string().trim().min(20).max(24_000) });
export const ExtraStatusInput = z.object({ status: z.enum(["accepted", "rejected", "suggested"]) });
export type ProfileExtraDto = { id: string; source: ExtraSource; section: string; text: string; ref: string | null; status: "suggested" | "accepted" | "rejected" };
/** The model's answer: facts in the source that the resume doesn't state. */
export const ExtrasReply = z.object({
  items: z
    .array(z.object({ section: z.string().max(40), text: z.string().min(3).max(400), ref: z.string().max(300).nullable().optional() }))
    .max(12),
});


/**
 * Straight to the application form where the applicant system has one at a known address, so the person skips the
 * job description page: Lever's /apply, Ashby's /application. Other links are returned unchanged.
 */
export function applyFormUrl(url: string): string {
  try {
    const u = new URL(url);
    const path = u.pathname.replace(/\/+$/, "");
    if (u.hostname === "jobs.lever.co" && /^\/[^/]+\/[0-9a-f-]{36}$/i.test(path)) return `${u.origin}${path}/apply${u.search}`;
    if (u.hostname === "jobs.ashbyhq.com" && /^\/[^/]+\/[0-9a-f-]{36}$/i.test(path)) return `${u.origin}${path}/application${u.search}`;
    return url;
  } catch {
    return url;
  }
}
