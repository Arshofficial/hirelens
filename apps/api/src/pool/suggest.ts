import type { Queryable } from "../db/index.js";
import { AppError } from "../lib/errors.js";

/**
 * Resume-aware job categories ("segregation"): detect the candidate's skills from their resume,
 * group them into role families, and count how many pooled postings fall in each family.
 * Deterministic and free (no LLM call) — it runs whenever the pool or resume changes.
 */

type Family = { key: string; label: string; skills: string[]; role?: string };

// skill → regex (word-boundary aware; handles "node.js", "c#", "power automate" etc.)
const SKILLS: Record<string, RegExp> = {
  react: /\breact(\.js)?\b/i,
  "next.js": /\bnext\.?js\b/i,
  angular: /\bangular\b/i,
  vue: /\bvue(\.js)?\b/i,
  typescript: /\btypescript\b/i,
  javascript: /\bjavascript\b/i,
  css: /\b(css|tailwind|sass)\b/i,
  "node.js": /\bnode(\.js|js)?\b/i,
  express: /\bexpress\b/i,
  python: /\bpython\b/i,
  java: /\bjava\b(?!script)/i,
  "spring boot": /\bspring\b/i,
  go: /\b(golang|go developer|go engineer)\b/i,
  "c#": /(\bc#|\.net\b|\bdotnet\b)/i,
  sql: /\b(sql|postgres(ql)?|mysql)\b/i,
  mongodb: /\bmongo(db)?\b/i,
  graphql: /\bgraphql\b/i,
  azure: /\bazure\b/i,
  aws: /\baws\b|amazon web services/i,
  gcp: /\bgcp\b|google cloud/i,
  docker: /\bdocker\b/i,
  kubernetes: /\bkubernetes\b|\bk8s\b/i,
  terraform: /\bterraform\b/i,
  "ci/cd": /\bci\/?cd\b|github actions|jenkins|azure devops/i,
  sharepoint: /\bsharepoint\b|\bspfx\b/i,
  "power automate": /\bpower automate\b|\bpower platform\b|\bpower apps\b/i,
  spark: /\bspark\b|\bpyspark\b/i,
  airflow: /\bairflow\b/i,
  pytorch: /\bpytorch\b|\btensorflow\b/i,
  llm: /\bllm\b|\brag\b|\bembeddings?\b|\bgenerative ai\b|\bgenai\b/i,
  playwright: /\bplaywright\b|\bcypress\b|\bselenium\b/i,
  "react native": /\breact native\b/i,
  swift: /\bswift\b|\bios\b/i,
  kotlin: /\bkotlin\b|\bandroid\b/i,
};

const FAMILIES: Family[] = [
  { key: "frontend", role: "frontend developer", label: "Frontend", skills: ["react", "next.js", "angular", "vue", "typescript", "javascript", "css"] },
  { key: "backend", role: "backend engineer", label: "Backend", skills: ["node.js", "express", "python", "java", "spring boot", "go", "c#", "sql", "mongodb", "graphql"] },
  { key: "fullstack", role: "full stack developer", label: "Full-stack", skills: ["react", "node.js", "typescript", "sql", "mongodb", "express"] },
  { key: "cloud", role: "devops engineer", label: "Cloud & DevOps", skills: ["azure", "aws", "gcp", "docker", "kubernetes", "terraform", "ci/cd"] },
  { key: "m365", role: "sharepoint developer", label: "Microsoft 365", skills: ["sharepoint", "power automate", "azure", "c#"] },
  { key: "data", role: "data engineer", label: "Data", skills: ["sql", "python", "spark", "airflow"] },
  { key: "ai", role: "machine learning engineer", label: "AI / ML", skills: ["python", "pytorch", "llm"] },
  { key: "qa", role: "qa automation engineer", label: "QA & Testing", skills: ["playwright"] },
  { key: "mobile", role: "mobile developer", label: "Mobile", skills: ["react native", "swift", "kotlin"] },
];

// Words/phrases to look for in postings for each skill (OR-ed via websearch_to_tsquery).
const TERMS: Record<string, string[]> = {
  react: ["react"], "next.js": ["nextjs", "next.js"], angular: ["angular"], vue: ["vue"], typescript: ["typescript"], javascript: ["javascript"],
  css: ["css", "tailwind"], "node.js": ["node", "nodejs", "node.js"], express: ["express"], python: ["python"], java: ["java"], "spring boot": ["spring"],
  go: ["golang"], "c#": ["dotnet", ".net", "c#"], sql: ["sql", "postgresql", "postgres", "mysql"], mongodb: ["mongodb"], graphql: ["graphql"],
  azure: ["azure"], aws: ["aws"], gcp: ["gcp"], docker: ["docker"], kubernetes: ["kubernetes", "k8s"], terraform: ["terraform"], "ci/cd": ["ci/cd", "jenkins", "devops"],
  sharepoint: ["sharepoint", "spfx"], "power automate": ["power automate", "power platform"], spark: ["spark"], airflow: ["airflow"],
  pytorch: ["pytorch", "tensorflow"], llm: ["llm", "rag", "genai"], playwright: ["playwright", "cypress", "selenium"], "react native": ["react native"],
  swift: ["swift", "ios"], kotlin: ["kotlin", "android"],
};

export const websearch = (skills: string[]) =>
  skills.flatMap((s) => TERMS[s] ?? [s]).map((t) => (t.includes(" ") ? `"${t}"` : t)).join(" or ");

const DISPLAY: Record<string, string> = {
  react: "React", "next.js": "Next.js", angular: "Angular", vue: "Vue", typescript: "TypeScript", javascript: "JavaScript", css: "CSS",
  "node.js": "Node.js", express: "Express", python: "Python", java: "Java", "spring boot": "Spring Boot", go: "Go", "c#": "C#/.NET",
  sql: "SQL", mongodb: "MongoDB", graphql: "GraphQL", azure: "Azure", aws: "AWS", gcp: "GCP", docker: "Docker", kubernetes: "Kubernetes",
  terraform: "Terraform", "ci/cd": "CI/CD", sharepoint: "SharePoint", "power automate": "Power Automate", spark: "Spark", airflow: "Airflow",
  pytorch: "PyTorch", llm: "LLMs", playwright: "Test automation", "react native": "React Native", swift: "iOS", kotlin: "Android",
};
export const displaySkill = (s: string) => DISPLAY[s] ?? s;

export function detectSkills(text: string): string[] {
  return Object.entries(SKILLS)
    .filter(([, re]) => re.test(text))
    .map(([k]) => k);
}

export type Suggestion = { key: string; label: string; skills: string[]; query: string; count: number; remoteCount: number };

/** Families the resume supports, each with the number of pooled postings that fit it. */
export async function resumeSuggestions(q: Queryable, userId: string, resumeId: string, limit = 5): Promise<{ skills: string[]; suggestions: Suggestion[] }> {
  const [doc] = await q.query<{ raw_text: string | null; status: string }>(
    "select raw_text, status from public.documents where id = $1 and user_id = $2 and kind = 'resume'",
    [resumeId, userId],
  );
  if (!doc) throw new AppError("NOT_FOUND", "Resume not found");
  if (doc.status !== "ready" || !doc.raw_text) return { skills: [], suggestions: [] };

  const skills = detectSkills(doc.raw_text);
  const have = new Set(skills);
  const candidates = FAMILIES.map((f) => ({ f, mine: f.skills.filter((s) => have.has(s)) }))
    // a family needs real evidence: 2+ of its skills (1 is enough for narrow families)
    .filter(({ f, mine }) => mine.length >= (f.skills.length <= 3 ? 1 : 2))
    .sort((a, b) => b.mine.length / b.f.skills.length - a.mine.length / a.f.skills.length);

  const out: Suggestion[] = [];
  for (const { f, mine } of candidates) {
    const [row] = await q.query<{ n: number; remote: number }>(
      `select count(*)::int as n, count(*) filter (where remote)::int as remote
         from public.postings where search @@ websearch_to_tsquery('english', $1)`,
      [websearch(mine)],
    );
    const top = mine.slice(0, 3);
    out.push({
      key: f.key,
      label: f.label,
      skills: top.map(displaySkill),
      query: `${top.join(" ")} jobs`,
      count: Number(row?.n ?? 0),
      remoteCount: Number(row?.remote ?? 0),
    });
  }
  return {
    skills,
    suggestions: out.filter((s) => s.count > 0).sort((a, b) => b.count - a.count).slice(0, limit),
  };
}

/** One role family seen from a candidate's resume: what carries over, what's missing, how many live jobs. */
export type CareerOption = { label: string; role: string; transfer: number; have: string[]; missing: string[]; liveJobs: number };

/**
 * Grounding for career-change advice: every role family with the share of its core skills the resume
 * already shows, the gaps, and live job counts in the pool. Sorted by how easy the move is.
 */
export async function careerMap(q: Queryable, resumeText: string): Promise<CareerOption[]> {
  const have = new Set(detectSkills(resumeText));
  const out: CareerOption[] = [];
  for (const f of FAMILIES) {
    const mine = f.skills.filter((s) => have.has(s));
    const [row] = await q.query<{ n: number }>("select count(*)::int as n from public.postings where search @@ websearch_to_tsquery('english', $1)", [
      f.role ?? f.label,
    ]);
    out.push({
      label: f.label,
      role: f.role ?? f.label.toLowerCase(),
      transfer: Math.round((100 * mine.length) / f.skills.length),
      have: mine.map(displaySkill),
      missing: f.skills.filter((s) => !have.has(s)).slice(0, 4).map(displaySkill),
      liveJobs: Number(row?.n ?? 0),
    });
  }
  return out.sort((a, b) => b.transfer - a.transfer || b.liveJobs - a.liveJobs);
}
