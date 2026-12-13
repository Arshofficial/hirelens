import { convert } from "html-to-text";
import { RetryableError } from "../lib/errors.js";

/**
 * Job sources = public job APIs only (no scraping of sites whose terms forbid it).
 * Each adapter normalises one API into RawPosting. Paginated sources (newest first)
 * support backfill: page 1 = newest, higher pages = older postings.
 */
export type RawPosting = {
  externalId: string;
  title: string;
  company: string;
  location: string;
  remote: boolean;
  country?: string | null;
  url: string;
  description: string;
  tags: string[];
  postedAt: Date | null;
};

export type SourcePage = { postings: RawPosting[]; hasMore: boolean };

export interface JobSource {
  readonly key: string;
  /** Minimum time between calls, to respect each provider's limits. */
  readonly minIntervalMs: number;
  readonly paginated: boolean;
  fetchPage(page: number, signal: AbortSignal): Promise<SourcePage>;
}

const MIN = 60_000;
const UA = { "user-agent": "HireLensBot/0.1 (+https://github.com/Arshofficial/hirelens)", accept: "application/json" };

export function htmlToText(html: string): string {
  const decoded = html.includes("&lt;")
    ? html.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&")
    : html;
  return convert(decoded, { wordwrap: false, selectors: [{ selector: "a", options: { ignoreHref: true } }, { selector: "img", format: "skip" }] })
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, 20_000);
}

const toDate = (v: unknown): Date | null => {
  if (v === null || v === undefined || v === "") return null;
  const d = typeof v === "number" ? new Date(v < 1e12 ? v * 1000 : v) : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d;
};
const str = (v: unknown) => (typeof v === "string" ? v.trim() : v === null || v === undefined ? "" : String(v));
const isRemote = (...parts: unknown[]) => /\bremote|anywhere|work from home|wfh\b/i.test(parts.map(str).join(" "));

async function getJson(url: string, signal: AbortSignal): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(url, { headers: UA, signal, redirect: "follow" });
  } catch (e) {
    throw new RetryableError(`fetch failed: ${(e as Error).message}`);
  }
  if (res.status === 429 || res.status >= 500) throw new RetryableError(`HTTP ${res.status} from ${new URL(url).host}`);
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).host}`);
  return res.json();
}

// ---------- Arbeitnow (free, no key, paginated, newest first) ----------
type ArbeitnowJob = { slug: string; company_name: string; title: string; description: string; remote: boolean; url: string; tags?: string[]; job_types?: string[]; location: string; created_at: number };
export function arbeitnow(): JobSource {
  return {
    key: "arbeitnow",
    minIntervalMs: 4 * MIN,
    paginated: true,
    async fetchPage(page, signal) {
      const json = (await getJson(`https://www.arbeitnow.com/api/job-board-api?page=${page}`, signal)) as { data?: ArbeitnowJob[]; links?: { next?: string | null } };
      return { postings: (json.data ?? []).map(normalizeArbeitnow), hasMore: Boolean(json.links?.next) };
    },
  };
}
export const normalizeArbeitnow = (j: ArbeitnowJob): RawPosting => ({
  externalId: j.slug,
  title: str(j.title),
  company: str(j.company_name),
  location: str(j.location),
  remote: Boolean(j.remote) || isRemote(j.location),
  url: j.url,
  description: htmlToText(str(j.description)),
  tags: [...(j.tags ?? []), ...(j.job_types ?? [])].map(str).filter(Boolean).slice(0, 12),
  postedAt: toDate(j.created_at),
});

// ---------- Remotive (free, no key; asks for few calls/day and a link back) ----------
type RemotiveJob = { id: number; url: string; title: string; company_name: string; category?: string; tags?: string[]; job_type?: string; publication_date?: string; candidate_required_location?: string; description?: string };
export function remotive(): JobSource {
  return {
    key: "remotive",
    minIntervalMs: 6 * 60 * MIN,
    paginated: false,
    async fetchPage(_page, signal) {
      const json = (await getJson("https://remotive.com/api/remote-jobs?limit=200", signal)) as { jobs?: RemotiveJob[] };
      return { postings: (json.jobs ?? []).map(normalizeRemotive), hasMore: false };
    },
  };
}
export const normalizeRemotive = (j: RemotiveJob): RawPosting => ({
  externalId: String(j.id),
  title: str(j.title),
  company: str(j.company_name),
  location: str(j.candidate_required_location) || "Remote",
  remote: true,
  url: j.url,
  description: htmlToText(str(j.description)),
  tags: [str(j.category), str(j.job_type), ...(j.tags ?? []).map(str)].filter(Boolean).slice(0, 12),
  postedAt: toDate(j.publication_date),
});

// ---------- Greenhouse public job board API (per company board token) ----------
type GhJob = { id: number; title: string; absolute_url: string; location?: { name?: string }; content?: string; updated_at?: string; first_published?: string; company_name?: string; departments?: { name: string }[] };
export function greenhouse(board: string): JobSource {
  return {
    key: `greenhouse:${board}`,
    minIntervalMs: 60 * MIN,
    paginated: false,
    async fetchPage(_page, signal) {
      const json = (await getJson(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(board)}/jobs?content=true`, signal)) as { jobs?: GhJob[] };
      return { postings: (json.jobs ?? []).map((j) => normalizeGreenhouse(j, board)), hasMore: false };
    },
  };
}
export const normalizeGreenhouse = (j: GhJob, board: string): RawPosting => ({
  externalId: String(j.id),
  title: str(j.title),
  company: str(j.company_name) || board,
  location: str(j.location?.name),
  remote: isRemote(j.location?.name, j.title),
  url: j.absolute_url,
  description: htmlToText(str(j.content)),
  tags: (j.departments ?? []).map((d) => str(d.name)).filter(Boolean),
  postedAt: toDate(j.first_published ?? j.updated_at),
});

// ---------- Lever public postings API ----------
type LeverJob = { id: string; text: string; hostedUrl: string; createdAt?: number; descriptionPlain?: string; additionalPlain?: string; workplaceType?: string; categories?: { location?: string; team?: string; commitment?: string } };
export function lever(company: string): JobSource {
  return {
    key: `lever:${company}`,
    minIntervalMs: 60 * MIN,
    paginated: false,
    async fetchPage(_page, signal) {
      const json = (await getJson(`https://api.lever.co/v0/postings/${encodeURIComponent(company)}?mode=json`, signal)) as LeverJob[];
      return { postings: (Array.isArray(json) ? json : []).map((j) => normalizeLever(j, company)), hasMore: false };
    },
  };
}
export const normalizeLever = (j: LeverJob, company: string): RawPosting => ({
  externalId: j.id,
  title: str(j.text),
  company,
  location: str(j.categories?.location),
  remote: j.workplaceType === "remote" || isRemote(j.categories?.location),
  url: j.hostedUrl,
  description: [str(j.descriptionPlain), str(j.additionalPlain)].filter(Boolean).join("\n\n").slice(0, 20_000),
  tags: [str(j.categories?.team), str(j.categories?.commitment)].filter(Boolean),
  postedAt: toDate(j.createdAt),
});

// ---------- Ashby public job board API ----------
type AshbyJob = { id: string; title: string; jobUrl: string; location?: string; isRemote?: boolean; workplaceType?: string; descriptionPlain?: string; descriptionHtml?: string; publishedAt?: string; department?: string; employmentType?: string };
export function ashby(org: string): JobSource {
  return {
    key: `ashby:${org}`,
    minIntervalMs: 60 * MIN,
    paginated: false,
    async fetchPage(_page, signal) {
      const json = (await getJson(`https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(org)}`, signal)) as { jobs?: AshbyJob[] };
      return { postings: (json.jobs ?? []).map((j) => normalizeAshby(j, org)), hasMore: false };
    },
  };
}
export const normalizeAshby = (j: AshbyJob, org: string): RawPosting => ({
  externalId: j.id,
  title: str(j.title),
  company: org,
  location: str(j.location),
  remote: Boolean(j.isRemote) || j.workplaceType === "Remote" || isRemote(j.location),
  url: j.jobUrl,
  description: str(j.descriptionPlain) || htmlToText(str(j.descriptionHtml)),
  tags: [str(j.department), str(j.employmentType)].filter(Boolean),
  postedAt: toDate(j.publishedAt),
});

// ---------- Adzuna (free API key; country-wide aggregator, paginated, newest first) ----------
type AdzunaJob = { id: string | number; title: string; redirect_url: string; description?: string; created?: string; company?: { display_name?: string }; location?: { display_name?: string }; category?: { label?: string }; contract_time?: string };
/** Countries Adzuna's job API covers. */
export const ADZUNA_COUNTRIES = ["in", "us", "gb", "ca", "au", "br", "de", "fr", "nl", "pl", "at", "ch", "be", "es", "it", "mx", "nz", "sg", "za"];

export function adzuna(appId: string, appKey: string, country: string, minIntervalMs = 15 * MIN): JobSource {
  return {
    key: `adzuna:${country}`,
    minIntervalMs, // free tier is ~250 calls/day across all countries: spread by createSources
    paginated: true,
    async fetchPage(page, signal) {
      const qs = new URLSearchParams({ app_id: appId, app_key: appKey, results_per_page: "50", sort_by: "date", "content-type": "application/json" });
      const json = (await getJson(`https://api.adzuna.com/v1/api/jobs/${country}/search/${page}?${qs}`, signal)) as { results?: AdzunaJob[]; count?: number };
      const results = json.results ?? [];
      return { postings: results.map((j) => normalizeAdzuna(j, country)), hasMore: results.length === 50 && page < 100 };
    },
  };
}
export const normalizeAdzuna = (j: AdzunaJob, country: string): RawPosting => ({
  externalId: String(j.id),
  title: htmlToText(str(j.title)),
  company: str(j.company?.display_name) || "Unknown company",
  location: str(j.location?.display_name),
  remote: isRemote(j.title, j.location?.display_name, j.description),
  country,
  url: j.redirect_url,
  description: htmlToText(str(j.description)),
  tags: [str(j.category?.label), str(j.contract_time)].filter(Boolean),
  postedAt: toDate(j.created),
});

// ---------- Jooble (free API key on request; 60+ countries; POST, paginated) ----------
// Docs: https://jooble.org/api/about. Keys have usage limits, so each location refreshes rarely.
type JoobleJob = { id?: string | number; title?: string; location?: string; snippet?: string; salary?: string; source?: string; type?: string; link?: string; company?: string; updated?: string };
// Free Jooble keys have a small, fixed number of requests: each location refreshes every 3 days, with a
// lifetime cap in the ingestor (JOOBLE_MAX_CALLS).
export function jooble(apiKey: string, location: string, keywords: string, minIntervalMs = 3 * 24 * 60 * MIN): JobSource {
  const slug = location.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return {
    key: `jooble:${slug}`,
    minIntervalMs,
    paginated: true,
    async fetchPage(page, signal) {
      let res: Response;
      try {
        res = await fetch(`https://jooble.org/api/${encodeURIComponent(apiKey)}`, {
          method: "POST",
          headers: { ...UA, "content-type": "application/json" },
          body: JSON.stringify({ keywords, location, page: String(page), ResultOnPage: "50" }),
          signal,
        });
      } catch (e) {
        throw new RetryableError(`fetch failed: ${(e as Error).message}`);
      }
      if (res.status === 429 || res.status >= 500) throw new RetryableError(`HTTP ${res.status} from jooble.org`);
      if (!res.ok) throw new Error(`HTTP ${res.status} from jooble.org`);
      const json = (await res.json()) as { jobs?: JoobleJob[]; totalCount?: number };
      const jobs = (json.jobs ?? []).filter((j) => j.link && j.title);
      // Few pages per location: the key's quota is shared by every location.
      return { postings: jobs.map((j) => normalizeJooble(j, location)), hasMore: jobs.length >= 20 && page < 3 };
    },
  };
}
export const normalizeJooble = (j: JoobleJob, searchedLocation: string): RawPosting => ({
  externalId: String(j.id ?? j.link),
  title: htmlToText(str(j.title)),
  company: str(j.company) || "Unknown company",
  // Jooble's location is often just a city: keep the searched country with it so location matching works.
  location: [str(j.location), searchedLocation].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(", "),
  remote: isRemote(j.title, j.location, j.type, j.snippet),
  url: str(j.link),
  description: htmlToText(str(j.snippet)),
  tags: [str(j.type), str(j.source)].filter(Boolean),
  postedAt: toDate(j.updated),
});

// ---------- Jobicy (free, no key; remote jobs filtered by where candidates may live) ----------
// Docs: https://jobicy.com/jobs-rss-feed — "query a few times a day", so each region refreshes every 6h.
type JobicyJob = { id: number; url: string; jobTitle: string; companyName: string; jobGeo?: string; jobType?: string[] | string; jobIndustry?: string[] | string; jobExcerpt?: string; jobDescription?: string; pubDate?: string };
export function jobicy(geo: string): JobSource {
  return {
    key: `jobicy:${geo}`,
    minIntervalMs: 6 * 60 * MIN,
    paginated: false,
    async fetchPage(_page, signal) {
      const json = (await getJson(`https://jobicy.com/api/v2/remote-jobs?count=50&geo=${encodeURIComponent(geo)}`, signal)) as { jobs?: JobicyJob[] };
      return { postings: (json.jobs ?? []).map(normalizeJobicy), hasMore: false };
    },
  };
}
const arr = (v: unknown) => (Array.isArray(v) ? v.map(str) : v ? [str(v)] : []);
export const normalizeJobicy = (j: JobicyJob): RawPosting => ({
  externalId: String(j.id),
  title: htmlToText(str(j.jobTitle)),
  company: str(j.companyName) || "Unknown company",
  location: `Remote · ${str(j.jobGeo) || "Anywhere"}`,
  remote: true,
  url: str(j.url),
  description: htmlToText(str(j.jobDescription) || str(j.jobExcerpt)),
  tags: [...arr(j.jobIndustry), ...arr(j.jobType)].map((t) => htmlToText(t)).filter(Boolean).slice(0, 8),
  postedAt: toDate(j.pubDate),
});

// ---------- Himalayas (free, no key). Terms: credit Himalayas with a link, use applicationLink unchanged,
// show only on our own site, remove expired jobs. https://himalayas.app/api ----------
type HimalayasJob = {
  guid?: string; title?: string; companyName?: string; description?: string; excerpt?: string; applicationLink?: string;
  locationRestrictions?: string[]; categories?: string[]; seniority?: string[] | string; employmentType?: string; pubDate?: number; expiryDate?: number;
};
/** One source per country: the search returns jobs open to that country, including worldwide ones. */
export function himalayas(country: string): JobSource {
  return {
    key: `himalayas:${country.toLowerCase()}`,
    minIntervalMs: 3 * MIN,
    paginated: true,
    async fetchPage(page, signal) {
      const json = (await getJson(
        `https://himalayas.app/jobs/api/search?country=${encodeURIComponent(country)}&sort=recent&page=${page}`,
        signal,
      )) as { jobs?: HimalayasJob[] };
      const now = Date.now() / 1000;
      const jobs = (json.jobs ?? []).filter((j) => !j.expiryDate || j.expiryDate > now);
      return { postings: jobs.map(normalizeHimalayas).filter((p) => p.externalId && p.url), hasMore: (json.jobs ?? []).length > 0 && page < 400 };
    },
  };
}
export const normalizeHimalayas = (j: HimalayasJob): RawPosting => {
  const where = (j.locationRestrictions ?? []).map(str).filter(Boolean);
  return {
    externalId: str(j.guid),
    title: htmlToText(str(j.title)),
    company: str(j.companyName) || "Unknown company",
    location: `Remote · ${where.length ? where.slice(0, 4).join(", ") : "Worldwide"}`,
    remote: true,
    country: null,
    url: str(j.applicationLink),
    description: htmlToText(str(j.description) || str(j.excerpt)),
    tags: [...(j.categories ?? []), ...arr(j.seniority), str(j.employmentType)].map(str).filter(Boolean).slice(0, 8),
    postedAt: j.pubDate ? new Date(j.pubDate * 1000) : null,
  };
};

// ---------- Remote OK (free, no key). Terms: link back to the job on Remote OK and name it as the source. ----------
type RemoteOkJob = { id?: string | number; slug?: string; url?: string; position?: string; company?: string; location?: string; description?: string; tags?: string[]; date?: string; epoch?: number };
export function remoteok(): JobSource {
  return {
    key: "remoteok",
    minIntervalMs: 6 * 60 * MIN,
    paginated: false,
    async fetchPage(_page, signal) {
      const json = (await getJson("https://remoteok.com/api", signal)) as RemoteOkJob[];
      // The first element is Remote OK's legal notice, not a job.
      const jobs = (Array.isArray(json) ? json : []).filter((j) => j && j.position && j.url);
      return { postings: jobs.map(normalizeRemoteOk), hasMore: false };
    },
  };
}
export const normalizeRemoteOk = (j: RemoteOkJob): RawPosting => ({
  externalId: str(j.id ?? j.slug),
  title: htmlToText(str(j.position)),
  company: str(j.company) || "Unknown company",
  location: `Remote · ${str(j.location) || "Worldwide"}`,
  remote: true,
  url: str(j.url), // the Remote OK job page: their terms ask for this link back
  description: htmlToText(str(j.description)),
  tags: (j.tags ?? []).map(str).filter(Boolean).slice(0, 8),
  postedAt: j.epoch ? new Date(j.epoch * 1000) : toDate(j.date),
});

// ---------- Sample (offline, for local dev/tests/e2e). Always labelled "Test". ----------
const ROLES = [
  ["Senior React Engineer", "React, TypeScript, Next.js, Jest, accessibility", "Frontend"],
  ["Full-Stack Developer (Node.js)", "Node.js, Express, PostgreSQL, React, Docker", "Engineering"],
  ["SharePoint SPFx Developer", "SPFx, React, TypeScript, Power Automate, Microsoft Graph, PnPjs", "Microsoft 365"],
  ["Platform Engineer", "Kubernetes, Terraform, AWS, Go, Prometheus", "Infrastructure"],
  ["Data Engineer", "Python, Spark, Airflow, dbt, BigQuery", "Data"],
  ["Machine Learning Engineer", "Python, PyTorch, MLOps, Docker, embeddings", "AI"],
  ["Backend Engineer (Java)", "Java, Spring Boot, Kafka, MySQL, JUnit", "Backend"],
  ["QA Automation Engineer", "Playwright, Cypress, TypeScript, API testing, CI", "Quality"],
  ["Azure Cloud Developer", "Azure Functions, App Service, Bicep, Node.js, Azure DevOps", "Cloud"],
  ["Product Engineer (LLM apps)", "TypeScript, RAG, pgvector, evals, Next.js", "AI"],
] as const;
const COMPANIES = ["Nimbus Labs", "Orbit Works", "Kestrel Systems", "Lumen Grid", "Pinecrest AI", "Harbor Stack"];
const CITIES = ["Bengaluru, India", "Gurugram, India", "Noida, India", "Hyderabad, India", "Pune, India", "Remote (India)", "Remote (Global)"];

function sampleJob(n: number, postedAt: Date): RawPosting {
  const [role, skills, team] = ROLES[n % ROLES.length]!;
  const company = COMPANIES[n % COMPANIES.length]!;
  const city = CITIES[n % CITIES.length]!;
  const years = 2 + (n % 5);
  return {
    externalId: `sample-${n}`,
    title: `Test Posting – ${role}`,
    company: `Test Company – ${company}`,
    location: city,
    remote: city.startsWith("Remote"),
    country: "in",
    url: `https://example.com/jobs/sample-${n}`,
    description: `Test posting (sample data, not a real vacancy).\n\nRequirements\n- ${years}+ years of professional experience\n${skills
      .split(", ")
      .map((s) => `- Experience with ${s}`)
      .join("\n")}\nNice to have\n- Startup experience\n- Mentoring engineers`,
    tags: [team, ...skills.split(", ").slice(0, 3)],
    postedAt,
  };
}

/** 8 pages of dated sample postings, plus a few "new" ones every 10 minutes so ticks find fresh jobs. */
export function sample(now: () => Date = () => new Date()): JobSource {
  const PER_PAGE = 15;
  const PAGES = 8;
  return {
    key: "sample",
    minIntervalMs: 0,
    paginated: true,
    async fetchPage(page) {
      const t = now();
      if (page === 1) {
        const bucket = Math.floor(t.getTime() / (10 * MIN));
        const fresh = [0, 1, 2].map((i) => ({ ...sampleJob(bucket * 3 + i, new Date(bucket * 10 * MIN)), externalId: `sample-new-${bucket}-${i}` }));
        const head = Array.from({ length: PER_PAGE }, (_, i) => sampleJob(i, new Date(t.getTime() - (i + 1) * 3600_000)));
        return { postings: [...fresh, ...head], hasMore: true };
      }
      if (page > PAGES) return { postings: [], hasMore: false };
      const start = (page - 1) * PER_PAGE;
      const postings = Array.from({ length: PER_PAGE }, (_, i) => sampleJob(start + i, new Date(t.getTime() - (page * 24 + i) * 3600_000)));
      return { postings, hasMore: page < PAGES };
    },
  };
}

export type SourceConfig = {
  JOB_SOURCES: string;
  GREENHOUSE_BOARDS: string;
  LEVER_COMPANIES: string;
  ASHBY_ORGS: string;
  ADZUNA_APP_ID?: string;
  ADZUNA_APP_KEY?: string;
  ADZUNA_COUNTRY: string;
  /** Comma-separated Adzuna country codes, or "all". Overrides ADZUNA_COUNTRY. */
  ADZUNA_COUNTRIES?: string;
  JOOBLE_API_KEY?: string;
  JOOBLE_LOCATIONS: string;
  JOOBLE_KEYWORDS: string;
  JOBICY_GEOS: string;
  HIMALAYAS_COUNTRIES: string;
};

const list = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);

export function createSources(cfg: SourceConfig): JobSource[] {
  const enabled = new Set(list(cfg.JOB_SOURCES));
  const out: JobSource[] = [];
  if (enabled.has("sample")) out.push(sample());
  if (enabled.has("arbeitnow")) out.push(arbeitnow());
  if (enabled.has("remotive")) out.push(remotive());
  if (enabled.has("greenhouse")) out.push(...list(cfg.GREENHOUSE_BOARDS).map(greenhouse));
  if (enabled.has("lever")) out.push(...list(cfg.LEVER_COMPANIES).map(lever));
  if (enabled.has("ashby")) out.push(...list(cfg.ASHBY_ORGS).map(ashby));
  if (enabled.has("adzuna") && cfg.ADZUNA_APP_ID && cfg.ADZUNA_APP_KEY) {
    const wanted = cfg.ADZUNA_COUNTRIES?.trim() === "all" ? ADZUNA_COUNTRIES : list(cfg.ADZUNA_COUNTRIES || cfg.ADZUNA_COUNTRY).map((c) => c.toLowerCase());
    const countries = wanted.filter((c) => ADZUNA_COUNTRIES.includes(c));
    // Free key: 250/day, 1,000/week, 2,500/month. Pace all countries to ~75 calls/day (≈2,300/month);
    // hard caps in the ingestor stop calls at the limits whatever the pace.
    const every = Math.max(15, Math.ceil((countries.length * 24 * 60) / 75)) * MIN;
    out.push(...countries.map((c) => adzuna(cfg.ADZUNA_APP_ID!, cfg.ADZUNA_APP_KEY!, c, every)));
  }
  if (enabled.has("jooble") && cfg.JOOBLE_API_KEY) out.push(...list(cfg.JOOBLE_LOCATIONS).map((l) => jooble(cfg.JOOBLE_API_KEY!, l, cfg.JOOBLE_KEYWORDS)));
  if (enabled.has("jobicy")) out.push(...list(cfg.JOBICY_GEOS).map(jobicy));
  if (enabled.has("himalayas")) out.push(...list(cfg.HIMALAYAS_COUNTRIES).map(himalayas));
  if (enabled.has("remoteok")) out.push(remoteok());
  return out;
}
