/**
 * Seeds the public demo account with "Test"-labelled data by running the REAL pipeline
 * (ingest → match → tailor) with whatever LLM_PROVIDER is configured. Idempotent.
 *
 *   npm run seed            # uses DATABASE_URL / LLM_PROVIDER from env
 */
import { tailor } from "../src/services/match.js";
import { enqueue } from "../src/services/queue.js";
import { addTextDoc, bootstrap } from "./bootstrap.js";

const RESUME = `Test Resume – Demo Candidate
Full-stack developer, 4 years. (Fictional demo profile.)
Experience
- Built React and TypeScript web parts for a recruitment operations team serving US and India recruiters.
- Developed Node.js and Express REST APIs backed by PostgreSQL; added indexes that cut a slow report query from 9s to 1.2s.
- Automated approval workflows with Power Automate and integrated Microsoft Graph.
- Deployed services to Azure App Service with GitHub Actions pipelines.
- Wrote Jest unit tests and a Playwright smoke suite that runs on every pull request.
Education
- M.Tech, Computer Science (demo)
Skills: React, TypeScript, Node.js, Express, PostgreSQL, SQL, Azure, GitHub Actions, Jest, Playwright`;

const JD_FRONTEND = `Test JD – Frontend Engineer (Demo Co)
Requirements
- 3+ years building production apps with React and TypeScript
- Experience consuming REST APIs
- Automated testing (Jest, Playwright or Cypress)
- CI/CD with GitHub Actions
Nice to have
- Next.js
- Accessibility (WCAG) experience
- Design systems`;

const JD_PLATFORM = `Test JD – Platform Engineer (Demo Co)
Requirements
- Kubernetes in production
- Infrastructure as code with Terraform
- Go or Python services
- PostgreSQL operations
Nice to have
- Azure
- Observability with Prometheus and Grafana`;

const { deps, db, drain, env, log } = await bootstrap();
const userId = env.DEMO_USER_ID;

const existing = await db.query("select id from public.documents where user_id = $1 and is_demo", [userId]);
if (existing.length) {
  log.info({ documents: existing.length }, "demo data already seeded; nothing to do");
  await db.close();
  process.exit(0);
}

const resumeId = await addTextDoc(deps, userId, "resume", "Test Resume – Demo Candidate", RESUME, true);
const jdIds = [
  { id: await addTextDoc(deps, userId, "jd", "Test JD – Frontend Engineer (Demo Co)", JD_FRONTEND, true), company: "Test Company – Demo Co", role: "Test Role – Frontend Engineer" },
  { id: await addTextDoc(deps, userId, "jd", "Test JD – Platform Engineer (Demo Co)", JD_PLATFORM, true), company: "Test Company – Demo Co", role: "Test Role – Platform Engineer" },
];
await drain();

for (const jd of jdIds) {
  const { job } = await enqueue(db, { userId, type: "match", payload: { resumeId, jdId: jd.id }, idempotencyKey: `seed:match:${resumeId}:${jd.id}` });
  await drain();
  const [done] = await db.query<{ status: string; result: { reportId: string } | null; last_error: string | null }>("select status, result, last_error from public.jobs where id = $1", [job.id]);
  if (done?.status !== "succeeded") throw new Error(`demo match failed: ${done?.last_error}`);
  const reportId = done.result!.reportId;
  await tailor(deps, userId, reportId, { userId, subject: userId, requestId: "seed", budget: env.DAILY_TOKEN_BUDGET });
  const [rep] = await db.query<{ score: number }>("select score from public.match_reports where id = $1", [reportId]);
  await db.query("insert into public.applications (user_id, jd_id, report_id, company, role, score, status) values ($1,$2,$3,$4,$5,$6,$7)", [
    userId,
    jd.id,
    reportId,
    jd.company,
    jd.role,
    rep!.score,
    jd === jdIds[0] ? "applied" : "analysed",
  ]);
  log.info({ reportId, score: rep!.score }, "seeded demo report");
}
await db.close();
