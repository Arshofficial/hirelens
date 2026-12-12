import { JOB_CODE_RE } from "@hirelens/shared";
import { z } from "zod";
import { normalizeQuery } from "./search.js";

/**
 * Deterministic intent router for the chat box. Clear cases (Job IDs, job searches, "jobs for my
 * resume", questions about the user's own documents) are routed for free; everything else goes to
 * the LLM as open conversation, which may itself turn into a job search.
 */
export type Intent =
  | { kind: "job_code"; code: string }
  | { kind: "find_jobs"; query: string }
  | { kind: "jobs_for_resume" }
  | { kind: "help" }
  | { kind: "ask_documents" }
  | { kind: "converse" };

const RESUME_MATCH = /\b(match|fit|suit(?:able|s)?|best|recommend\w*|relevant|right)\b[^.?!]*\b(my|me|i)\b[^.?!]*\b(resume|cv|profile|skills|experience)\b|\bjobs?\b[^.?!]*\b(for|matching|based on)\b[^.?!]*\b(my|me)\b|\b(suit\w*|fit\w*|best|right|good|ideal|relevant)\b[^.?!]*\bfor me\b/i;
const JOB_WORDS = /\b(jobs?|roles?|positions?|openings?|vacanc(?:y|ies)|postings?|hiring|opportunit(?:y|ies)|internships?)\b/i;
const TITLE_WORDS = /\b(developer|engineer|analyst|manager|designer|architect|scientist|intern|lead|devops|sre|qa|tester|consultant|administrator|specialist)s?\b/i;
const DOC_QUESTION = /\b(my|i|i'm|i've|me)\b/i;
/** Questions about the user's own documents: answered with citations from their resume/JDs. */
const OWN_DOCS =
  /\b(my|mine)\b[^.?!]*\b(resume|cv|experience|skills?|profile|background|projects?|documents?|education|career|work history|jd|job description)\b|\b(have|did|do|am|was)\s+i\b[^.?!]*\b(us\w*|work\w*|buil\w*|deploy\w*|lead|led|know|experience\w*|deliver\w*|manag\w*|writ\w*|wrote|ship\w*)\b|\bi'?ve\s+(used|worked|built|deployed|led)\b|\b(require|missing)\b[^.?!]*\b(i|i'm|me|my)\b/i;
const HELP = /^\s*(help|what can you do|how does (this|it) work|how do i use (this|it)|what is this)\b/i;
const QUESTION_START = /^(what|which|how|why|when|where|who|do|does|did|can|could|should|would|is|are|tell|summar|explain|list|hi|hello|hey|thanks|thank)\b/i;

export function routeIntent(message: string): Intent {
  const code = message.match(JOB_CODE_RE)?.[0];
  if (code) return { kind: "job_code", code: code.toUpperCase() };
  if (HELP.test(message) && message.length < 40) return { kind: "help" };
  if (RESUME_MATCH.test(message)) return { kind: "jobs_for_resume" };
  if (OWN_DOCS.test(message)) return { kind: "ask_documents" };
  if (JOB_WORDS.test(message) && !QUESTION_START.test(message.trim())) return { kind: "find_jobs", query: message };
  if (TITLE_WORDS.test(message) && !DOC_QUESTION.test(message) && !QUESTION_START.test(message.trim())) return { kind: "find_jobs", query: message };
  // Short keyword queries ("remote react", "spfx gurugram") are job searches, not conversation.
  const words = message.trim().split(/\s+/);
  if (words.length <= 5 && !/[?]/.test(message) && !DOC_QUESTION.test(message) && !QUESTION_START.test(message.trim()))
    return { kind: "find_jobs", query: message };
  return { kind: "converse" };
}

export const HELP_TEXT =
  "I'm your job-search copilot. Chat with me about roles, skills or your next move, or search the live pool directly: " +
  "“react developer jobs in Bengaluru”, “remote data engineer”, or a Job ID like HL-ABC1234. " +
  "Attach your resume with the + button and I'll rank jobs by how well they fit you, answer questions about your experience with citations, " +
  "and for any job: score the match, suggest grounded resume bullets, and track your application.";

/** What the LLM returns for open conversation. */
export const ConverseOutput = z.object({
  reply: z.string().trim().min(1).max(1_500),
  search: z.string().trim().max(120).nullable(),
});

/** Offline guess of a search from free text (used by the mock provider only). */
export function guessSearch(message: string): string | null {
  if (!JOB_WORDS.test(message) && !TITLE_WORDS.test(message)) return null;
  const cleaned = message
    .replace(/\b\w+'\w+\b/g, " ")
    .replace(/\b(what|which|are|is|there|any|do|you|have|can|could|show|get|like|love|work|working|as|out|to|be|become|would|about)\b/gi, " ");
  const { text, remote } = normalizeQuery(cleaned);
  const q = `${remote ? "remote " : ""}${text}`.trim();
  return q || null;
}
