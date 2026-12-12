import { JOB_CODE_RE } from "@hirelens/shared";

/**
 * Deterministic intent router for the chat box. It is free, instant and testable; the LLM is
 * only used where it adds value (answering questions over the user's documents, matching).
 */
export type Intent =
  | { kind: "job_code"; code: string }
  | { kind: "find_jobs"; query: string }
  | { kind: "jobs_for_resume" }
  | { kind: "help" }
  | { kind: "ask_documents" };

const RESUME_MATCH = /\b(match|fit|suit(?:able|s)?|best|recommend\w*|relevant|right)\b[^.?!]*\b(my|me|i)\b[^.?!]*\b(resume|cv|profile|skills|experience)\b|\bjobs?\b[^.?!]*\b(for|matching|based on)\b[^.?!]*\b(my|me)\b/i;
const JOB_WORDS = /\b(jobs?|roles?|positions?|openings?|vacanc(?:y|ies)|postings?|hiring|opportunit(?:y|ies)|internships?)\b/i;
const TITLE_WORDS = /\b(developer|engineer|analyst|manager|designer|architect|scientist|intern|lead|devops|sre|qa|tester|consultant|administrator|specialist)s?\b/i;
const DOC_QUESTION = /\b(my|i|i'm|i've|me)\b/i;
const HELP = /^\s*(hi|hello|hey|help|what can you do|how does this work|start)\b/i;

export function routeIntent(message: string): Intent {
  const code = message.match(JOB_CODE_RE)?.[0];
  if (code) return { kind: "job_code", code: code.toUpperCase() };
  if (HELP.test(message) && message.length < 40) return { kind: "help" };
  if (RESUME_MATCH.test(message)) return { kind: "jobs_for_resume" };
  // "What does the platform job require that I'm missing?" is about the user's documents.
  if (JOB_WORDS.test(message) && !/\b(require|missing|my resume|my cv)\b/i.test(message)) return { kind: "find_jobs", query: message };
  if (TITLE_WORDS.test(message) && !DOC_QUESTION.test(message)) return { kind: "find_jobs", query: message };
  // Short keyword queries ("remote react", "spfx gurugram") are job searches, not questions.
  const words = message.trim().split(/\s+/);
  if (words.length <= 5 && !/[?]/.test(message) && !DOC_QUESTION.test(message) && !/^(what|which|how|why|when|where|who|do|does|did|can|is|are|tell|summar|explain|list)\b/i.test(message))
    return { kind: "find_jobs", query: message };
  return { kind: "ask_documents" };
}

export const HELP_TEXT =
  "I search a live pool of public job postings and match them against your resume. Try: " +
  "“react developer jobs in Bengaluru”, “remote data engineer”, a Job ID like HL-ABC1234, " +
  "or “jobs that match my resume” after you attach a resume with the + button. " +
  "Open any job to see its details, run a match score, get grounded resume bullets, and track it.";
