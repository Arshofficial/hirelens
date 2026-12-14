import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { JD, RESUME, USER_A, USER_B, auth, setup } from "./helpers.js";
import { makePdf } from "./pdf.js";
import { routeIntent } from "../src/pool/assistant.js";
import { PoolIngestor, jobCode } from "../src/pool/ingest.js";
import { normalizeQuery, searchPostings } from "../src/pool/search.js";
import { detectSkills } from "../src/pool/suggest.js";
import {
  htmlToText,
  normalizeAdzuna,
  normalizeJobicy,
  normalizeJooble,
  createSources,
  normalizeHimalayas,
  normalizeRemoteOk,
  normalizeArbeitnow,
  normalizeAshby,
  normalizeGreenhouse,
  normalizeLever,
  normalizeRemotive,
  sample,
  type JobSource,
} from "../src/pool/sources.js";

describe("source adapters normalise each API", () => {
  it("arbeitnow", () => {
    const p = normalizeArbeitnow({ slug: "react-dev-1", company_name: "Acme", title: "React Dev", description: "<p>Build <b>UI</b></p>", remote: false, url: "https://x/1", tags: ["React"], job_types: ["full time"], location: "Berlin", created_at: 1765000000 });
    expect(p).toMatchObject({ externalId: "react-dev-1", company: "Acme", description: "Build UI", tags: ["React", "full time"], remote: false });
    expect(p.postedAt?.getUTCFullYear()).toBe(2025);
  });
  it("remotive", () => {
    expect(normalizeRemotive({ id: 7, url: "https://r/7", title: "SRE", company_name: "Co", candidate_required_location: "India", publication_date: "2026-12-01T10:00:00", description: "<ul><li>K8s</li></ul>" })).toMatchObject({ externalId: "7", remote: true, location: "India" });
  });
  it("greenhouse decodes escaped HTML", () => {
    const p = normalizeGreenhouse({ id: 9, title: "Engineer", absolute_url: "https://g/9", location: { name: "Remote - India" }, content: "&lt;p&gt;Hello &amp;amp; welcome&lt;/p&gt;" }, "acme");
    expect(p.description).toBe("Hello & welcome");
    expect(p.remote).toBe(true);
    expect(p.company).toBe("acme");
  });
  it("lever, ashby, adzuna", () => {
    expect(normalizeLever({ id: "a1", text: "PM", hostedUrl: "https://l/a1", createdAt: 1765000000000, workplaceType: "remote", categories: { location: "Pune" } }, "co")).toMatchObject({ remote: true, location: "Pune" });
    expect(normalizeAshby({ id: "b2", title: "Data Eng", jobUrl: "https://a/b2", isRemote: false, location: "Bengaluru", descriptionPlain: "Spark" }, "org")).toMatchObject({ description: "Spark", remote: false });
    expect(normalizeAdzuna({ id: 3, title: "<strong>Java</strong> Developer", redirect_url: "https://z/3", company: { display_name: "Z" }, location: { display_name: "Noida" }, created: "2026-12-10T00:00:00Z" }, "in")).toMatchObject({ title: "Java Developer", country: "in" });
    expect(normalizeJooble({ id: 9, title: "React Developer", location: "Lahore", company: "Test Co", link: "https://jooble.org/desc/9", snippet: "<b>React</b> role", updated: "2026-12-10T00:00:00" }, "Pakistan")).toMatchObject({
      externalId: "9",
      location: "Lahore, Pakistan",
      description: "React role",
      remote: false,
    });
    expect(normalizeJobicy({ id: 5, url: "https://jobicy.com/jobs/5", jobTitle: "Test Frontend Engineer", companyName: "Test Co", jobGeo: "APAC", jobType: ["full-time"], jobIndustry: ["Engineering"], pubDate: "2026-12-10 10:00:00" })).toMatchObject({
      location: "Remote · APAC",
      remote: true,
      tags: ["Engineering", "full-time"],
    });
  });
  it("htmlToText strips markup", () => {
    expect(htmlToText("<h1>Hi</h1><script>x</script>")).toContain("HI");
  });
});

describe("source configuration", () => {
  const base = { JOB_SOURCES: "adzuna,jooble,jobicy", GREENHOUSE_BOARDS: "", LEVER_COMPANIES: "", ASHBY_ORGS: "", ADZUNA_COUNTRY: "in", JOOBLE_LOCATIONS: "India,Pakistan", JOOBLE_KEYWORDS: "developer", JOBICY_GEOS: "apac,emea", HIMALAYAS_COUNTRIES: "IN,US" };
  it("adds one Adzuna source per country, spreading the free daily quota", () => {
    const s = createSources({ ...base, ADZUNA_APP_ID: "x", ADZUNA_APP_KEY: "y", ADZUNA_COUNTRIES: "all" });
    const adz = s.filter((x) => x.key.startsWith("adzuna:"));
    expect(adz.map((x) => x.key)).toContain("adzuna:br");
    expect(adz.length).toBe(19);
    expect(adz[0]!.minIntervalMs * (200 / adz.length)).toBeGreaterThanOrEqual(24 * 3600_000 - 60_000); // ≤ ~200 calls/day in total
  });
  it("needs keys for Adzuna and Jooble; Jobicy needs none", () => {
    const keys = createSources(base).map((x) => x.key);
    expect(keys).toEqual(["jobicy:apac", "jobicy:emea"]);
    const withJooble = createSources({ ...base, JOOBLE_API_KEY: "k" }).map((x) => x.key);
    expect(withJooble).toEqual(expect.arrayContaining(["jooble:india", "jooble:pakistan"]));
  });
  it("Himalayas (one per country) and Remote OK need no keys", () => {
    const keys = createSources({ ...base, JOB_SOURCES: "himalayas,remoteok" }).map((x) => x.key);
    expect(keys).toEqual(["himalayas:in", "himalayas:us", "remoteok"]);
  });
  it("normalises Himalayas jobs with the Himalayas apply link and drops nothing needed", () => {
    const p = normalizeHimalayas({
      guid: "test-guid-1",
      title: "Test Backend Engineer",
      companyName: "Test Co",
      description: "<p>Test role</p>",
      applicationLink: "https://himalayas.app/companies/test-co/jobs/test-backend-engineer?utm_source=api",
      locationRestrictions: ["India", "Singapore"],
      categories: ["Engineering"],
      seniority: ["Mid-level"],
      employmentType: "Full Time",
      pubDate: 1765584000,
    });
    expect(p).toMatchObject({ externalId: "test-guid-1", location: "Remote · India, Singapore", remote: true, url: expect.stringContaining("himalayas.app") });
    expect(p.postedAt?.getUTCFullYear()).toBe(2025);
    expect(normalizeHimalayas({ guid: "g2", title: "Test", applicationLink: "https://himalayas.app/x", locationRestrictions: [] }).location).toBe("Remote · Worldwide");
  });
  it("normalises Remote OK jobs, linking back to Remote OK", () => {
    const p = normalizeRemoteOk({ id: "123", url: "https://remoteok.com/remote-jobs/123-test", position: "Test Frontend Dev", company: "Test Co", location: "", tags: ["react"], epoch: 1765584000 });
    expect(p).toMatchObject({ externalId: "123", url: "https://remoteok.com/remote-jobs/123-test", location: "Remote · Worldwide", tags: ["react"] });
  });
});

describe("chat intent router", () => {
  it.each([
    ["HL-ABCD234 details", "job_code"],
    ["react developer jobs in bangalore", "find_jobs"],
    ["remote data engineer", "find_jobs"],
    ["show me jobs that match my resume", "jobs_for_resume"],
    ["which roles fit my profile best?", "jobs_for_resume"],
    ["Which cloud have I deployed services to?", "ask_documents"],
    ["What does the platform job require that I'm missing?", "ask_documents"],
    ["help", "help"],
    ["Suggest me top 1 role that suits me the best. No vague results. I need to find the top 1 only", "jobs_for_resume"],
    ["which job suits me best?", "jobs_for_resume"],
    ["jobs i can apply to with my skills", "jobs_for_resume"],
    ["Suggest me top 3 react jobs that suit me", "find_jobs"],
    ["give me top 2 jobs most suitable for me from the pool", "jobs_for_resume"],
    ["hi", "converse"],
    ["how should I prepare for a system design interview?", "converse"],
    ["I want to move from banking into product management", "converse"],
    ["what jobs suit someone who likes data and design?", "converse"],
    ["have I used Kubernetes?", "ask_documents"],
    ["remote react", "find_jobs"],
    ["spfx gurugram", "find_jobs"],
    ["summarise my experience", "ask_documents"],
  ])("%s → %s", (msg, kind) => {
    expect(routeIntent(msg).kind).toBe(kind);
  });
  it("detects skills from resume text without false friends", () => {
    expect(detectSkills("Built React and Node.js APIs on Azure with PostgreSQL; JavaScript and C#")).toEqual(
      expect.arrayContaining(["react", "node.js", "azure", "sql", "javascript", "c#"]),
    );
    expect(detectSkills("JavaScript only")).not.toContain("java");
  });
  it("normalises queries and city aliases", () => {
    expect(normalizeQuery("Find remote React jobs in Bangalore")).toEqual({ text: "react bengaluru", remote: true });
  });
  it("job codes are stable and well-formed", () => {
    expect(jobCode("sample", "x")).toBe(jobCode("sample", "x"));
    expect(jobCode("sample", "x")).toMatch(/^HL-[A-Z2-9]{7}$/);
  });
});

describe("pool ingestion: new batch, otherwise backfill", () => {
  let t: Awaited<ReturnType<typeof setup>>;
  beforeAll(async () => {
    t = await setup();
  });
  afterAll(async () => t.db.close());

  it("first tick inserts the newest page; repeat ticks backfill older pages until done", async () => {
    const fixed = new Date("2026-12-12T12:00:00Z");
    let clock = fixed;
    const pool = new PoolIngestor(t.deps, [sample(() => clock)], { embedBatch: 50, maxAgeDays: 365, maxRows: 10_000, budget: 10_000_000 });
    const r1 = await pool.tick(fixed);
    expect(r1.runs[0]).toMatchObject({ mode: "new", page: 1, inserted: 18 });
    // Every refresh also loads one older page from a key-less feed that's still filling in.
    expect(r1.runs[1]).toMatchObject({ mode: "backfill", page: 2, inserted: 15 });
    const r2 = await pool.tick(fixed);
    expect(r2.runs.map((r) => [r.mode, r.page])).toEqual([["new", 1], ["backfill", 3]]);
    for (let i = 0; i < 10; i++) await pool.tick(fixed);
    const [c] = await t.db.query<{ backfill_page: number; backfill_done: boolean }>("select backfill_page, backfill_done from public.source_cursors where source = 'sample'");
    expect(c).toEqual({ backfill_page: 8, backfill_done: true });
    const later = new Date(fixed.getTime() + 11 * 60_000);
    clock = later;
    const r3 = await pool.tick(later);
    expect(r3.runs).toHaveLength(1);
    expect(r3.runs[0]!.inserted).toBe(3); // the new 10-minute batch
    const [{ n }] = (await t.db.query<{ n: number }>("select count(*)::int as n from public.postings where embedding is not null")) as [{ n: number }];
    expect(n).toBeGreaterThan(50);
  });

  it("skips postings older than the age limit, so refresh and hourly prune don't make the total swing", async () => {
    const pool = new PoolIngestor(t.deps, [], { embedBatch: 0, maxAgeDays: 45, maxRows: 10_000, budget: 1e7 });
    const base = { company: "Test Co", location: "Remote", remote: true, description: "Test posting", tags: [] };
    const old = { ...base, externalId: "test-old", title: "Test Old Role", url: "https://example.com/old", postedAt: new Date(Date.now() - 90 * 86_400_000) };
    const fresh = { ...base, externalId: "test-fresh", title: "Test Fresh Role", url: "https://example.com/fresh", postedAt: new Date() };
    const undated = { ...base, externalId: "test-undated", title: "Test Undated Role", url: "https://example.com/undated", postedAt: null };
    expect(await pool.upsert("test-age", [old, fresh, undated] as never)).toBe(2);
    await pool.prune();
    expect(await pool.upsert("test-age", [old, fresh, undated] as never)).toBe(0); // nothing to re-add after prune
    const rows = await t.db.query<{ external_id: string }>("select external_id from public.postings where source = 'test-age' order by 1");
    expect(rows.map((r) => r.external_id)).toEqual(["test-fresh", "test-undated"]);
  });

  it("keeps every posting younger than 45 days (no row cap) and removes only older ones", async () => {
    const pool = new PoolIngestor(t.deps, [], { embedBatch: 0, maxAgeDays: 45, budget: 1e7 });
    const day = 86_400_000;
    const mk = (id: string, ageDays: number) => ({ externalId: id, title: `Test Role ${id}`, company: "Test Co", location: "Remote", remote: true, url: `https://example.com/${id}`, description: "Test posting", tags: [], postedAt: new Date(Date.now() - ageDays * day) });
    const fresh = Array.from({ length: 1500 }, (_, i) => mk(`test-keep-${i}`, i % 44));
    expect(await pool.upsert("test-nocap", fresh as never)).toBe(1500);
    await t.db.query("insert into public.postings (job_code, source, external_id, title, company, url, posted_at) values ('HL-TESTOLD46', 'test-nocap', 'test-46', 'Test Old', 'Test Co', 'https://example.com/46', now() - interval '46 days')");
    await pool.prune();
    const [{ n }] = (await t.db.query<{ n: number }>("select count(*)::int as n from public.postings where source = 'test-nocap'")) as [{ n: number }];
    expect(n).toBe(1500); // all 1,500 fresh kept, the 46-day-old one removed
  });

  it("pauses fetching (deletes nothing) when the database reaches the disk guard", async () => {
    const pool = new PoolIngestor(t.deps, [sample()], { embedBatch: 0, maxAgeDays: 365, budget: 1e7, pauseAtDbMb: 1 });
    const before = (await t.db.query<{ n: number }>("select count(*)::int as n from public.postings"))[0]!.n;
    const r = await pool.tick();
    expect(r.status).toBe("paused");
    const after = (await t.db.query<{ n: number }>("select count(*)::int as n from public.postings"))[0]!.n;
    expect(after).toBe(before);
  });

  it("leaves unchanged postings untouched on refresh, and rewrites only changed ones", async () => {
    const pool = new PoolIngestor(t.deps, [], { embedBatch: 0, maxAgeDays: 45, maxRows: 10_000, budget: 1e7 });
    const p = { externalId: "test-same", title: "Test Same Role", company: "Test Co", location: "Remote", remote: true, url: "https://example.com/same", description: "Test posting", tags: [], postedAt: new Date() };
    expect(await pool.upsert("test-churn", [p] as never)).toBe(1);
    const ctid = async () => ((await t.db.query<{ c: string }>("select ctid::text as c from public.postings where source = 'test-churn'")) as [{ c: string }])[0].c;
    const before = await ctid();
    expect(await pool.upsert("test-churn", [p] as never)).toBe(0);
    expect(await ctid()).toBe(before); // no new row version
    await pool.upsert("test-churn", [{ ...p, description: "Test posting, updated" }] as never);
    const [row] = await t.db.query<{ description: string }>("select description from public.postings where source = 'test-churn'");
    expect(row!.description).toBe("Test posting, updated");
  });

  it("switching embedding models clears stale vectors for re-embedding", async () => {
    const pool = new PoolIngestor(t.deps, [], { embedBatch: 10, maxAgeDays: 365, maxRows: 10_000, budget: 1e7 });
    await t.db.query("update public.postings set embedding_model = 'old-model' where embedding is not null");
    const r = await pool.reconcileEmbeddings();
    expect(r.postings).toBeGreaterThan(0);
    const [{ n }] = (await t.db.query<{ n: number }>("select count(*)::int as n from public.postings where embedding is not null")) as [{ n: number }];
    expect(n).toBe(0);
    expect(await pool.embedBatch()).toBe(10);
  });

  it("a held lease makes concurrent ticks skip", async () => {
    const pool = new PoolIngestor(t.deps, [sample()], { embedBatch: 0, maxAgeDays: 365, maxRows: 10_000, budget: 1e7 });
    await t.db.query("update public.source_cursors set updated_at = now() where source = '__lock__'");
    expect((await pool.tick()).status).toBe("locked");
    await t.db.query("update public.source_cursors set updated_at = 'epoch' where source = '__lock__'");
  });

  it("a failing source is logged and does not break the tick", async () => {
    const broken: JobSource = { key: "broken", minIntervalMs: 0, paginated: true, fetchPage: async () => { throw new Error("boom"); } };
    const pool = new PoolIngestor(t.deps, [broken], { embedBatch: 0, maxAgeDays: 365, maxRows: 10_000, budget: 1e7 });
    const r = await pool.tick();
    expect(r.runs[0]).toMatchObject({ source: "broken", error: "boom" });
    const [run] = await t.db.query<{ ok: boolean }>("select ok from public.ingest_runs where source = 'broken'");
    expect(run!.ok).toBe(false);
  });

  it("searches by Job ID, keywords and remote", async () => {
    const all = await searchPostings(t.db, { q: "spfx sharepoint", limit: 5 });
    expect(all.postings[0]!.title).toMatch(/SharePoint/);
    const byCode = await searchPostings(t.db, { q: `tell me about ${all.postings[0]!.jobCode.toLowerCase()}`, limit: 5 });
    expect(byCode.postings).toHaveLength(1);
    const remote = await searchPostings(t.db, { q: "remote react", limit: 10 });
    expect(remote.postings.every((p) => p.remote)).toBe(true);
    const city = await searchPostings(t.db, { q: "react jobs in bangalore", limit: 10 });
    expect(city.postings[0]!.location).toMatch(/Bengaluru/);
  });
});

describe("chat + posting API", () => {
  let t: Awaited<ReturnType<typeof setup>>;
  let resumeId = "";
  beforeAll(async () => {
    t = await setup({ CRON_SECRET: "test-cron-secret-123456" });
    t.deps.pool = new PoolIngestor(t.deps, [sample()], { embedBatch: 100, maxAgeDays: 365, maxRows: 10_000, budget: 1e7 });
    for (let i = 0; i < 3; i++) await t.deps.pool.tick();
  });
  afterAll(async () => t.db.close());

  const chat = async (message: string, extra: Record<string, unknown> = {}) =>
    (await t.app.request("/v1/chat", { method: "POST", headers: { ...auth(USER_A), "content-type": "application/json" }, body: JSON.stringify({ message, ...extra }) })).text();

  it("cron endpoint requires the secret", async () => {
    expect((await t.app.request("/internal/pool/tick", { method: "POST" })).status).toBe(401);
    const ok = await t.app.request("/internal/pool/tick", { method: "POST", headers: { "x-cron-secret": "test-cron-secret-123456" } });
    expect(ok.status).toBe(200);
  });

  it("keyword chat returns posting cards", async () => {
    const out = await chat("platform engineer jobs");
    expect(out).toContain("event: postings");
    expect(out).toMatch(/Platform Engineer/);
  });

  it("asks for a resume before resume-based matching", async () => {
    const out = await chat("jobs that match my resume");
    expect(out).toContain('"type":"need_resume"');
  });

  it("ranks the pool against an uploaded resume, then matches one posting end to end", async () => {
    const form = new FormData();
    form.set("kind", "resume");
    form.set("title", "Test Resume – Pool");
    form.set("file", new File([makePdf(RESUME.split("\n"))], "r.pdf", { type: "application/pdf" }));
    resumeId = (await (await t.app.request("/v1/documents", { method: "POST", headers: auth(USER_A), body: form })).json()).document.id;
    await t.drain();
    const out = await chat("which jobs fit my resume best?", { resumeId });
    expect(out).toContain("Closest to your resume");
    expect(out).toMatch(/"similarity":0\.\d+/);

    const { postings } = await (await t.app.request("/v1/postings?q=full-stack node", { headers: auth(USER_A) })).json();
    const res = await t.app.request(`/v1/postings/${postings[0].id}/match`, { method: "POST", headers: { ...auth(USER_A), "content-type": "application/json" }, body: JSON.stringify({ resumeId }) });
    expect(res.status).toBe(202);
    const { job } = await res.json();
    await t.drain();
    const done = await (await t.app.request(`/v1/jobs/${job.id}`, { headers: auth(USER_A) })).json();
    expect(done.job.status).toBe("succeeded");
    const { report } = await (await t.app.request(`/v1/matches/${done.job.result.reportId}`, { headers: auth(USER_A) })).json();
    expect(report.jdTitle).toMatch(/Full-Stack Developer.* · Test Company/);
    expect(report.score).toBeGreaterThan(0);
  });

  it("keyword search is re-ranked for the resume, with fit scores", async () => {
    const out = await chat("developer jobs", { resumeId });
    expect(out).toContain("ranked for your resume");
    expect(out).toMatch(/"fit":\d+/);
  });

  it("open conversation goes to the LLM and can turn into a job search", async () => {
    const small = await chat("hi there, I'm not sure where to start", { history: [{ role: "user", text: "Test history turn" }] });
    expect(small).toContain('"kind":"converse"');
    expect(small).not.toContain("event: postings");
    const derived = await chat("I'd love to work as a data engineer, what's out there?", { resumeId });
    expect(derived).toContain('"kind":"converse"');
    expect(derived).toContain("event: postings");
  });

  it("suggests resume-based job categories with live counts", async () => {
    const res = await t.app.request(`/v1/postings/suggestions?resumeId=${resumeId}`, { headers: auth(USER_A) });
    const body = await res.json();
    expect(body.skills).toEqual(expect.arrayContaining(["react", "typescript", "node.js", "azure"]));
    const keys = body.suggestions.map((s: { key: string }) => s.key);
    expect(keys).toEqual(expect.arrayContaining(["frontend", "fullstack"]));
    for (const s of body.suggestions) expect(s.count).toBeGreaterThan(0);
    // the chip's query really finds postings
    const out = await chat(body.suggestions[0].query);
    expect(out).toContain("event: postings");
  });

  it("ranks jobs the user can take from their country first, and marks the rest", async () => {
    // USER_B has no resume: their device time zone says Germany, so on-site India jobs are "abroad".
    const h = { ...auth(USER_B), "x-timezone": "Europe/Berlin" };
    const res = await (await t.app.request("/v1/postings?q=engineer&limit=8", { headers: h })).json();
    expect(res.home).toMatchObject({ code: "DE", from: "timezone" });
    const flags = res.postings.map((x: { eligibility: { eligible: boolean } }) => x.eligibility.eligible);
    expect(flags[0]).toBe(true); // Remote (Global) first
    expect(flags.indexOf(false)).toBeGreaterThan(flags.lastIndexOf(true) - 1); // no eligible job after an ineligible one
    expect(res.postings.find((x: { eligibility: { eligible: boolean } }) => !x.eligibility.eligible).eligibility.label).toMatch(/On-site · India|Remote · India only/);

    // Asking for abroad keeps every job, ranked on relevance alone.
    const all = await (await t.app.request("/v1/postings?q=engineer&limit=8&abroad=true", { headers: h })).json();
    expect(all.abroad).toBe(true);
    expect(all.postings.some((x: { eligibility: { eligible: boolean } }) => !x.eligibility.eligible)).toBe(true);

    // The user's own choice wins over time zone.
    const chosen = await (await t.app.request("/v1/postings?q=engineer&limit=8", { headers: { ...h, "x-home-country": "IN" } })).json();
    expect(chosen.home).toMatchObject({ code: "IN", from: "choice" });
    expect(chosen.postings[0].eligibility.eligible).toBe(true);
  });

  it("pages through the whole pool in one stable order (no repeats, nothing skipped)", async () => {
    const ids: string[] = [];
    let total = 0;
    for (let offset = 0; offset < 500; offset += 5) {
      const r = await (await t.app.request(`/v1/postings?limit=5&offset=${offset}&abroad=true`, { headers: auth(USER_A) })).json();
      total = r.total;
      ids.push(...r.postings.map((x: { id: string }) => x.id));
      if (r.postings.length < 5) break;
    }
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBe(total);
  });

  it("answers 'top 1 that suits me' with exactly one named pick and its fit", async () => {
    const out = await chat("Suggest me top 1 role that suits me the best. No vague results. I need to find the top 1 only", { resumeId });
    const postings = JSON.parse(out.split("event: postings\ndata: ")[1]!.split("\n")[0]!);
    expect(postings.postings).toHaveLength(1);
    const text = [...out.matchAll(/event: delta\ndata: (.*)/g)].map((m) => JSON.parse(m[1]!).text).join("");
    expect(text).toMatch(new RegExp(`^Your best match: ${postings.postings[0].title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} at .*: \\d+% fit`));
    const react = await chat("Suggest me top 3 react jobs that suit me", { resumeId });
    const r = JSON.parse(react.split("event: postings\ndata: ")[1]!.split("\n")[0]!);
    expect(r.postings.length).toBeLessThanOrEqual(3);
    const fits = r.postings.map((x: { fit: number }) => x.fit);
    expect(fits).toEqual([...fits].sort((a: number, b: number) => b - a)); // ranked by fit, not keyword order
  });

  it("quick-action chips are personal: resume, location, match strength, recent searches", async () => {
    // No resume yet (USER_B): upload + location-based chips.
    const none = await (await t.app.request("/v1/postings/suggestions", { headers: { ...auth(USER_B), "x-timezone": "Asia/Kolkata" } })).json();
    expect(none.actions.map((a: { key: string }) => a.key)).toEqual(expect.arrayContaining(["upload", "home", "remote"]));
    expect(none.actions.find((a: { key: string }) => a.key === "home").label).toBe("Software jobs in India");

    // With a resume but placed in Germany, every strong match (India/remote-India Test postings) is abroad → offer them.
    const de = await (await t.app.request(`/v1/postings/suggestions?resumeId=${resumeId}`, { headers: { ...auth(USER_A), "x-home-country": "DE" } })).json();
    const abroad = de.actions.find((a: { key: string }) => a.key === "abroad");
    expect(abroad.label).toMatch(/^Strong matches outside Germany · \d+$/);
    const out = await chat(abroad.query, { resumeId });
    expect(out).toContain('"abroad":true');

    // Recent searches come from the user's saved chats.
    await t.app.request("/v1/chats/44444444-4444-4444-8444-444444444444", {
      method: "PUT",
      headers: { ...auth(USER_A), "content-type": "application/json" },
      body: JSON.stringify({ title: "Test recent: kotlin jobs", messages: [{ role: "user", text: "Test recent: kotlin jobs" }] }),
    });
    const again = await (await t.app.request(`/v1/postings/suggestions?resumeId=${resumeId}`, { headers: auth(USER_A) })).json();
    expect(again.actions.some((a: { tone?: string; label: string }) => a.tone === "recent" && a.label === "Test recent: kotlin jobs")).toBe(true);
  });

  it("posting detail by Job ID and pool stats", async () => {
    const { postings } = await (await t.app.request("/v1/postings?q=data engineer", { headers: auth(USER_A) })).json();
    const d = await (await t.app.request(`/v1/postings/${postings[0].jobCode}`, { headers: auth(USER_A) })).json();
    expect(d.posting.description).toContain("Requirements");
    const { stats } = await (await t.app.request("/v1/postings/stats", { headers: auth(USER_A) })).json();
    expect(stats.total).toBeGreaterThan(30);
    expect(stats.sources[0].source).toBe("sample");
  });

  it("pushes the live pool count when a refresh adds postings", async () => {
    const res = await t.app.request("/v1/postings/live", { headers: auth(USER_A) });
    const reader = res.body!.getReader();
    const dec = new TextDecoder();
    const next = async () => {
      let buf = "";
      while (!buf.includes("\n\n")) buf += dec.decode((await reader.read()).value);
      return JSON.parse(buf.match(/data: (.*)/)![1]!) as { total: number; inserted: number };
    };
    const first = await next();
    expect(first.total).toBeGreaterThan(0);
    await t.db.query("update public.source_cursors set last_run_at = null where source = 'sample'");
    const later = new Date(Date.now() + 30 * 60_000);
    const fresh = new PoolIngestor(t.deps, [sample(() => later)], { embedBatch: 0, maxAgeDays: 365, maxRows: 10_000, budget: 1e7 });
    void fresh.tick(later);
    const pushed = await next();
    expect(pushed.inserted).toBeGreaterThanOrEqual(3);
    expect(pushed.total).toBe(first.total + pushed.inserted);
    await reader.cancel();
  });

  it("still answers document questions with RAG", async () => {
    await t.app.request("/v1/documents", { method: "POST", headers: { ...auth(USER_A), "content-type": "application/json" }, body: JSON.stringify({ kind: "jd", title: "Test JD", text: JD }) });
    const out = await chat("Which cloud have I deployed services to?");
    expect(out).toContain("event: sources");
  });
});

describe("/health/feed", () => {
  it("is public and exposes counts only, never error text", async () => {
    const t = await setup();
    await t.db.query("insert into public.source_cursors (source, last_run_at, last_error, updated_at) values ('test-src', now(), 'boom https://x?app_key=SECRET', now())");
    const res = await t.app.request("/health/feed");
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).not.toContain("SECRET");
    expect(JSON.parse(body).sources).toEqual(expect.arrayContaining([expect.objectContaining({ source: "test-src", failing: true })]));
    await t.db.close();
  });
});

describe("free API call caps", () => {
  it("stops calling a keyed provider at its cap and skips quietly (not as a failure)", async () => {
    const t = await setup();
    let calls = 0;
    const src = { key: "jooble:test", minIntervalMs: 0, paginated: false, fetchPage: async () => (calls++, { postings: [], hasMore: false }) };
    const pool = new PoolIngestor(t.deps, [src], { embedBatch: 0, maxAgeDays: 45, maxRows: 10_000, budget: 1e7, callCaps: { "jooble:": { total: 2 } } });
    for (let i = 0; i < 4; i++) await pool.tick(new Date(Date.now() + i * 60_000));
    expect(calls).toBe(2);
    const last = await pool.tick(new Date(Date.now() + 10 * 60_000));
    expect(last.runs[0]).toMatchObject({ source: "jooble:test", skipped: "quota" });
    expect(last.runs[0]!.error).toBeUndefined();
    const [{ e }] = (await t.db.query<{ e: string | null }>("select last_error as e from public.source_cursors where source = 'jooble:test'")) as [{ e: string | null }];
    expect(e).toBeNull();
    await t.db.close();
  });
  it("paces Adzuna to stay inside the free month (~75 calls/day for all countries)", () => {
    const s = createSources({ JOB_SOURCES: "adzuna", GREENHOUSE_BOARDS: "", LEVER_COMPANIES: "", ASHBY_ORGS: "", ADZUNA_COUNTRY: "in", JOOBLE_LOCATIONS: "", JOOBLE_KEYWORDS: "", JOBICY_GEOS: "", HIMALAYAS_COUNTRIES: "", ADZUNA_APP_ID: "x", ADZUNA_APP_KEY: "y", ADZUNA_COUNTRIES: "in,us,gb,ca,au,br,de,fr,nl,pl,sg,za" });
    const perDay = s.reduce((n, x) => n + (24 * 3600_000) / x.minIntervalMs, 0);
    expect(perDay).toBeLessThanOrEqual(76);
    expect(perDay * 31).toBeLessThan(2500);
  });
});

describe("moving postings to a new database", () => {
  it("copies postings from the last 45 days with their Job IDs and vectors, and is safe to re-run", async () => {
    const { transferPostings } = await import("../src/pool/transfer.js");
    const a = await setup();
    const b = await setup();
    const day = 86_400_000;
    const pool = new PoolIngestor(a.deps, [], { embedBatch: 0, maxAgeDays: 365, budget: 1e7 });
    const mk = (id: string, ageDays: number) => ({ externalId: id, title: `Test Role ${id}`, company: "Test Co", location: "Remote", remote: true, url: `https://example.com/${id}`, description: "Test posting", tags: ["test"], postedAt: new Date(Date.now() - ageDays * day) });
    await pool.upsert("test-move", [mk("test-m1", 1), mk("test-m2", 30), mk("test-m3", 60)] as never);
    const vec = `[${Array.from({ length: 768 }, (_, i) => (i === 0 ? 1 : 0)).join(",")}]`;
    await a.db.query("update public.postings set embedding = $1::halfvec, embedding_model = 'test-model' where external_id = 'test-m1'", [vec]);
    const r = await transferPostings(a.db, b.db, { maxAgeDays: 45, batch: 1 });
    expect(r.copied).toBe(2);
    const src = await a.db.query<{ job_code: string }>("select job_code from public.postings where source = 'test-move' and external_id in ('test-m1','test-m2') order by 1");
    const dst = await b.db.query<{ job_code: string; has_vec: boolean }>("select job_code, embedding is not null as has_vec from public.postings where source = 'test-move' order by 1");
    expect(dst.map((d) => d.job_code)).toEqual(src.map((s) => s.job_code));
    expect(dst.filter((d) => d.has_vec)).toHaveLength(1);
    expect((await transferPostings(a.db, b.db, { maxAgeDays: 45 })).copied).toBe(0);
    await a.db.close();
    await b.db.close();
  });
});

describe("full job text in file storage", () => {
  it("keeps a summary + skills in the row and full texts in shared chunk files; falls back when the first store fails", async () => {
    const { mkdtempSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const { LocalStorage } = await import("../src/services/storage.js");
    const jt = await import("../src/pool/jobtext.js");
    const { getPosting } = await import("../src/pool/search.js");
    const t = await setup();
    const files = new LocalStorage(mkdtempSync(join(tmpdir(), "hl-jobs-")));
    const broken = { put: async () => { throw new Error("Test expired session"); }, get: async () => { throw new Error("x"); }, remove: async () => undefined };
    const failures: string[] = [];
    jt.setJobTextStores([{ name: "tb", store: broken }, { name: "sb", store: files }], (name) => failures.push(name));
    try {
      const pool = new PoolIngestor(t.deps, [], { embedBatch: 0, maxAgeDays: 45, budget: 1e7 });
      const long = (n: number) => `Test posting ${n}. ${"We build things with care. ".repeat(120)} Must know Kubernetes and Terraform.`;
      const mk = (n: number) => ({ externalId: `test-long-${n}`, title: `Test Platform Engineer ${n}`, company: "Test Co", location: "Remote", remote: true, url: `https://example.com/long/${n}`, description: long(n), tags: [], postedAt: new Date() });
      expect(await pool.upsert("test-text", [mk(1), mk(2), mk(3)] as never)).toBe(3);
      expect(failures).toContain("tb"); // Terabox failed, Supabase Storage took it
      const rows = await t.db.query<{ description: string; body_key: string; skills: string[]; job_code: string }>("select description, body_key, skills, job_code from public.postings where source = 'test-text' order by external_id");
      expect(rows.every((r) => r.description.length === jt.SUMMARY_CHARS)).toBe(true);
      expect(new Set(rows.map((r) => jt.chunkOf(r.body_key))).size).toBe(1); // one file for the whole page
      expect(rows[0]!.body_key.startsWith("sb:pool/")).toBe(true);
      expect(rows[0]!.skills).toEqual(expect.arrayContaining(["kubernetes", "terraform"])); // found past the summary
      expect((await getPosting(t.db, rows[1]!.job_code)).description).toBe(long(2));
      const hits = await t.db.query("select 1 from public.postings where search @@ websearch_to_tsquery('english', 'terraform') and source = 'test-text'");
      expect(hits).toHaveLength(3);
      // A row that kept only its summary (store was down) gets its full text on the next refresh.
      await t.db.query("update public.postings set body_key = null where external_id = 'test-long-3'");
      await pool.upsert("test-text", [mk(3)] as never);
      const [healed] = await t.db.query<{ body_key: string | null; job_code: string }>("select body_key, job_code from public.postings where external_id = 'test-long-3'");
      expect(healed!.body_key).toMatch(/^sb:pool\//);
      expect((await getPosting(t.db, healed!.job_code)).description).toBe(long(3));
      // Feeds holding summary-only rows are walked again once.
      await t.db.query("insert into public.source_cursors (source, backfill_page, backfill_done) values ('test-text', 7, true) on conflict (source) do update set backfill_page = 7, backfill_done = true");
      await t.db.query("update public.postings set body_key = null where external_id = 'test-long-2'");
      expect(await pool.healTruncated()).toBe(1);
      const [cur] = await t.db.query<{ backfill_page: number; backfill_done: boolean }>("select backfill_page, backfill_done from public.source_cursors where source = 'test-text'");
      expect(cur).toEqual({ backfill_page: 1, backfill_done: false });
      await pool.upsert("test-text", [mk(2)] as never);
      // Same texts again: nothing uploaded, no row rewritten.
      expect(await pool.upsert("test-text", [mk(1), mk(2), mk(3)] as never)).toBe(0);
      // The chunk file stays while any posting still uses it, and goes when none does.
      const chunkPath = jt.chunkOf(rows[0]!.body_key)!.slice(3);
      // (jobs 2 and 3 moved to new files above; job 1 still uses the first one)
      await pool.prune();
      await expect(files.get(chunkPath)).resolves.toBeTruthy();
      await t.db.query("update public.postings set posted_at = now() - interval '50 days' where source = 'test-text'");
      await pool.prune();
      await expect(files.get(chunkPath)).rejects.toThrow();
    } finally {
      jt.setJobTextStore(null);
      await t.db.close();
    }
  });
});

describe("Terabox store", () => {
  it("uploads with precreate → upload → create, downloads via the dlink, and deletes", async () => {
    const { TeraboxStorage } = await import("../src/services/terabox.js");
    const calls: string[] = [];
    const saved = new Map<string, Uint8Array>();
    let pending: Uint8Array | null = null;
    const fake = (async (input: string | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      const m = url.searchParams.get("method");
      calls.push(m ?? url.pathname);
      const ok = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { "content-type": "application/json" } });
      expect(new Headers(init?.headers).get("cookie")).toContain("ndus=test-ndus");
      if (m === "precreate") return ok({ errno: 0, uploadid: "test-up", block_list: [0] });
      if (m === "upload") {
        const fd = init!.body as FormData;
        pending = new Uint8Array(await (fd.get("file") as Blob).arrayBuffer());
        return ok({ md5: "x" });
      }
      if (m === "create") {
        saved.set(new URLSearchParams(String(init!.body)).get("path")!, pending!);
        return ok({ errno: 0 });
      }
      if (m === "download") return new Response(null, { status: 302, headers: { location: `https://test-dl.example/${encodeURIComponent(url.searchParams.get("path")!)}` } });
      if (url.hostname === "test-dl.example") return new Response(Buffer.from(saved.get(decodeURIComponent(url.pathname.slice(1)))!), { status: 200 });
      if (m === "filemanager") {
        for (const p of JSON.parse(new URLSearchParams(String(init!.body)).get("filelist")!) as string[]) saved.delete(p);
        return ok({ errno: 0 });
      }
      if (url.pathname.endsWith("/api/user/getinfo")) return ok({ errno: 0 });
      return new Response("", { status: 404 });
    }) as typeof fetch;
    const tb = new TeraboxStorage({ ndus: "test-ndus", jsToken: "test-js", bdstoken: "test-bds", fetchImpl: fake });
    expect(await tb.ping()).toBe(true);
    await tb.put("pool/test.json.gz", new Uint8Array([1, 2, 3]));
    expect(calls).toEqual(["/api/user/getinfo", "precreate", "upload", "create"]);
    expect([...(await tb.get("pool/test.json.gz"))]).toEqual([1, 2, 3]);
    await tb.remove("pool/test.json.gz");
    expect(saved.size).toBe(0);
  });
});

describe("catch-up after a fresh start", () => {
  it("loads several older pages per refresh while feeds are filling, then settles", async () => {
    const t = await setup();
    const pages: Record<string, number[]> = {};
    const feed = (key: string): JobSource => ({
      key,
      minIntervalMs: 0,
      paginated: true,
      fetchPage: async (page: number) => {
        (pages[key] ??= []).push(page);
        return {
          postings: [{ externalId: `${key}-${page}`, title: `Test Role ${key} ${page}`, company: "Test Co", location: "Remote", remote: true, url: `https://example.com/${key}/${page}`, description: "Test", tags: [], postedAt: new Date() }],
          hasMore: page < 3,
        };
      },
    });
    const pool = new PoolIngestor(t.deps, [feed("test-a"), feed("test-b"), feed("test-c")], { embedBatch: 0, maxAgeDays: 45, budget: 1e7, sourcesPerTick: 3 });
    expect(pool.catchingUp).toBe(true);
    await pool.tick();
    // Newest page from all three, plus an older page from each of them in the same refresh.
    expect(Object.values(pages).map((p) => p.length)).toEqual([2, 2, 2]);
    expect(pool.catchingUp).toBe(true);
    for (let i = 0; i < 4; i++) await pool.tick();
    expect(pool.catchingUp).toBe(false); // every feed reached its last page
    await t.db.close();
  });
});

describe("search: roles written several ways", () => {
  it("'front end developer' puts Frontend / Front-End jobs ahead of other developer jobs", async () => {
    const { searchPostings } = await import("../src/pool/search.js");
    const t = await setup();
    const pool = new PoolIngestor(t.deps, [], { embedBatch: 0, maxAgeDays: 45, budget: 1e7 });
    const mk = (id: string, title: string) => ({ externalId: id, title, company: "Test Co", location: "Remote", remote: true, url: `https://example.com/${id}`, description: `Test ${title}`, tags: [], postedAt: new Date() });
    await pool.upsert("test-fe", [mk("t1", "Backend Golang Developer"), mk("t2", "Senior Frontend Engineer"), mk("t3", "Front-End Developer"), mk("t4", "Guidewire Developer")] as never);
    const r = await searchPostings(t.db, { q: "front end developer", limit: 10 });
    expect(r.postings.map((p) => p.title).sort()).toEqual(["Front-End Developer", "Senior Frontend Engineer"]); // generic "developer" alone doesn't qualify
    expect(r.postings[0]!.title).toBe("Front-End Developer"); // matches both terms
    const r2 = await searchPostings(t.db, { q: "node.js c++ frontend", limit: 10 }); // punctuation doesn't break the query
    expect(r2.postings.map((p) => p.title)).toContain("Senior Frontend Engineer");
    await pool.upsert("test-fe", [mk("t5", "Full-Stack Developer (Node.js)")] as never);
    expect((await searchPostings(t.db, { q: "node developer", limit: 10 })).postings.map((p) => p.title)).toContain("Full-Stack Developer (Node.js)");
    expect((await searchPostings(t.db, { q: "full stack", limit: 10 })).postings[0]!.title).toBe("Full-Stack Developer (Node.js)");
    await t.db.close();
  });
});
