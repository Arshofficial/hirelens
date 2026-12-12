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
  | { kind: "find_jobs"; query: string; personal?: boolean }
  | { kind: "jobs_for_resume" }
  | { kind: "help" }
  | { kind: "ask_documents" }
  | { kind: "converse" };

const RESUME_MATCH = /\b(match|fit|suit(?:able|s)?|best|recommend\w*|relevant|right)\b[^.?!]*\b(my|me|i)\b[^.?!]*\b(resume|cv|profile|skills|experience)\b|\bjobs?\b[^.?!]*\b(for|matching|based on)\b[^.?!]*\b(my|me)\b|\b(suit\w*|fit\w*|best|right|good|ideal|relevant)\b[^.?!]*\bfor me\b|\b(jobs?|roles?|positions?|openings?)\b[^.?!]*\b(with|using|for|matching)\s+my\s+(skills?|resume|cv|profile|experience|background)\b/i;
const JOB_WORDS = /\b(jobs?|roles?|positions?|openings?|vacanc(?:y|ies)|postings?|hiring|opportunit(?:y|ies)|internships?)\b/i;
const TITLE_WORDS = /\b(developer|engineer|analyst|manager|designer|architect|scientist|intern|lead|devops|sre|qa|tester|consultant|administrator|specialist)s?\b/i;
const DOC_QUESTION = /\b(my|i|i'm|i've|me)\b/i;
/** Questions about the user's own documents: answered with citations from their resume/JDs. */
const OWN_DOCS =
  /\b(what|where|when|how long) did i\b|\bhow (many|much) years\b|\b(do|did) i have\b|\b(my|mine)\b[^.?!]*\b(resume|cv|experience|skills?|profile|background|projects?|documents?|education|career|work history|jd|job description)\b|\b(have|did|do|am|was)\s+i\b[^.?!]*\b(us\w*|work\w*|buil\w*|deploy\w*|lead|led|know|experience\w*|deliver\w*|manag\w*|writ\w*|wrote|ship\w*)\b|\bi'?ve\s+(used|worked|built|deployed|led)\b|\b(require|missing)\b[^.?!]*\b(i|i'm|me|my)\b/i;
/** "what suits me", "best role for me", "recommend me a job", "top 3 jobs I should apply to" — personal picks. */
const PERSONAL =
  /\b(suit\w*|fit\w*|match\w*|best|ideal|right|recommend\w*|suggest\w*|should i|top\s+\d+|most suitable)\b[^.?!]*\b(me|my|i|mine)\b|\b(me|my|i)\b[^.?!]*\b(suit\w*|fit\w*|match\w*|best|ideal|recommend\w*|suggest\w*|top\s+\d+)\b/i;
/** Words that frame a personal request but say nothing about WHICH jobs ("suggest me the top 1 role, no vague results"). */
const FRAMING =
  /\b(suggest\w*|recommend\w*|give|show|find|need|want|get|tell|list|please|pls|top|\d+|best|most|suit\w*|fit\w*|match\w*|ideal|right|good|relevant|me|my|mine|i|i'm|im|the|a|an|one|only|just|no|not|vague|generic|exact\w*|specific\w*|precise\w*|results?|answers?|role|roles|jobs?|positions?|openings?|opportunit\w*|that|which|who|what|for|to|of|on|in|based|should|apply|applying|can|could|would|resume|cv|profile|skills?|experience|really|actually|now|today|currently|available|pick|option|options|single|from|pool|out|there|this|these|any|some|or|and|with|is|are|be|look\w*|search\w*|wish|like|love|few|several|couple|something|anything|more|great|matching|matches|qualified|eligible|first|where|do|am|apply|could)\b/gi;

/** "top 3", "top one", "best 2" → how many results the user asked for (1–8), else undefined. */
export function requestedCount(message: string): number | undefined {
  const m = message.match(/\b(?:top|best|first)\s+(\d{1,2}|one|two|three|four|five)\b|\b(\d{1,2}|one|two|three|four|five)\s+(?:best|top)\b/i);
  if (!m) return /\b(single|the best (?:role|job|match|fit)|one (?:role|job))\b/i.test(message) ? 1 : undefined;
  const raw = (m[1] ?? m[2])!.toLowerCase();
  const n = { one: 1, two: 2, three: 3, four: 4, five: 5 }[raw] ?? Number(raw);
  return Math.min(8, Math.max(1, n));
}

/** "what am I qualified for", "which job should I apply to", "where do I fit" — personal picks too. */
const QUALIFIED = /^\s*(my\s+)?(top|best)\s*(\d{1,2}|one|two|three|four|five)?\s*(matches|fits|picks)\b|\b(qualified for|eligible for|should i apply|apply (to|for) first|where do i fit|am i (a )?(good )?(fit|match))\b/i;

const CAREER_CHANGE =
  /\b(career (change|switch|shift|move|pivot)|chang\w* (my )?(career|field|domain|stream|track|role)|switch\w* (to|into|career|field|roles?|domain)|transition\w*|pivot\w*|hop (in|into|to)|move (in)?to (a )?(new|different|another)|move into|new (field|domain|career)|different (field|domain|career|role)|what else|other (roles|fields|careers)|bored|pays? (more|better)|higher (pay|salary)|upskill\w*|can i (move|get|switch|become|transition))\b/i;

const HELP = /^\s*(help|what can you do|how does (this|it|the app|this app|hirelens) work|how do i use (this|it|the app|this app|hirelens)|what is this( app)?)\s*[?.!]*\s*$/i;
/** Small talk: answered by the assistant, never searched. */
const GREETING = /^\s*(hi|hello|hey|yo|hola|namaste|good (morning|afternoon|evening|night)|thanks?( you)?|thank you|ok(ay)?|cool|great|nice|bye|see you)\b[\s!.?,]*\w{0,12}[\s!.?]*$/i;
const QUESTION_START = /^(what|which|how|why|when|where|who|do|does|did|can|could|should|would|is|are|tell|summar|explain|list|hi|hello|hey|thanks|thank)\b/i;

export function routeIntent(message: string): Intent {
  const code = message.match(JOB_CODE_RE)?.[0];
  if (code) return { kind: "job_code", code: code.toUpperCase() };
  if (HELP.test(message)) return { kind: "help" };
  if (GREETING.test(message)) return { kind: "converse" };
  // Career moves need advice (what transfers, what to learn), not a ranked list of today's role.
  if (CAREER_CHANGE.test(message)) return { kind: "converse" };
  const advice = /^(what|how|why|should)\b/i.test(message.trim()) && /\b(learn|improve|skills?|prepare|interview|course|certif\w*|highlight)\b/i.test(message);
  const personal = RESUME_MATCH.test(message) || QUALIFIED.test(message) || (PERSONAL.test(message) && (JOB_WORDS.test(message) || TITLE_WORDS.test(message) || /\b(suit|fit|match)\w*\b/i.test(message)));
  if (!advice && personal) {
    // Personal pick. If they also named WHAT (a skill, title or place), search that, ranked for them;
    // otherwise rank the whole pool against their resume.
    const what = message
      .replace(FRAMING, " ")
      .replace(/[^\w+#.\s-]/g, " ")
      .replace(/(^|\s)[.-]+(?=\s|$)/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    return what.length >= 2 ? { kind: "find_jobs", query: what, personal: true } : { kind: "jobs_for_resume" };
  }
  if (OWN_DOCS.test(message)) return { kind: "ask_documents" };
  if (/\b(remote|wfh|work from home|hybrid|on-?site|part[- ]time|full[- ]time|freelance|contract)\s+(work|jobs?|roles?|gigs?)\b/i.test(message)) return { kind: "find_jobs", query: message };
  // "Are there any remote java jobs?" is a search, even though it's phrased as a question.
  if (JOB_WORDS.test(message) && /^(are there|is there|any|got any|do you have|anything)\b/i.test(message.trim())) return { kind: "find_jobs", query: message };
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
