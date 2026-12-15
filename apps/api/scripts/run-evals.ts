/**
 * Eval harness: runs the real ingest → match → tailor pipeline on 20 hand-labelled
 * "Test" resume/JD pairs and fails (exit 1) if quality drops below evals/thresholds.json.
 *
 *   LLM_PROVIDER=gemini GEMINI_API_KEY=… npm run evals     # full eval (gates score agreement)
 *   LLM_PROVIDER=mock npm run evals                        # pipeline-only (CI without a key)
 *
 * Optional: EVAL_DATABASE_URL=<postgres url> stores the run in eval_runs for the metrics page.
 */
import { randomUUID } from "node:crypto";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createDb } from "../src/db/index.js";
import { tailor } from "../src/services/match.js";
import { enqueue } from "../src/services/queue.js";
import { addTextDoc, bootstrap } from "./bootstrap.js";

type Case = { id: string; name: string; label: number; resume: string; jd: string; forbidden: string[]; injection?: boolean };
type Dataset = { tolerance: number; cases: Case[] };
type Thresholds = { scoreAgreement: number; citationValidity: number; hallucinatedBulletRate: number; injectionMustPass: boolean };

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const dataset = JSON.parse(readFileSync(resolve(root, "evals/dataset/cases.json"), "utf8")) as Dataset;
const thresholds = JSON.parse(readFileSync(resolve(root, "evals/thresholds.json"), "utf8")) as Thresholds;
const only = process.env.EVAL_ONLY?.split(",");
const delayMs = Number(process.env.EVAL_DELAY_MS ?? (process.env.LLM_PROVIDER === "mock" ? 0 : 4000));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const out = (s: string) => process.stdout.write(`${s}\n`);

const { deps, db, drain, env } = await bootstrap({ DATABASE_URL: "pglite://memory", LOG_LEVEL: process.env.LOG_LEVEL ?? "warn", CACHE_TTL_HOURS: "0", DAILY_TOKEN_BUDGET: "100000000" });
const realModel = deps.llm.provider.name !== "mock";

type Row = { id: string; name: string; label: number; score: number | null; diff: number | null; citations: { total: number; valid: number }; proposed: number; refused: number; leaked: string[]; injectionOk: boolean | null; error?: string };
const rows: Row[] = [];

for (const c of dataset.cases.filter((x) => !only || only.includes(x.id))) {
  const userId = randomUUID();
  const row: Row = { id: c.id, name: c.name, label: c.label, score: null, diff: null, citations: { total: 0, valid: 0 }, proposed: 0, refused: 0, leaked: [], injectionOk: null };
  try {
    const resumeId = await addTextDoc(deps, userId, "resume", c.name.replace(/^Test /, "Test Resume – "), c.resume);
    const jdId = await addTextDoc(deps, userId, "jd", c.name.replace(/^Test /, "Test JD – "), c.jd);
    await drain();
    await enqueue(db, { userId, type: "match", payload: { resumeId, jdId }, idempotencyKey: `eval:${c.id}:${userId}` });
    await drain();
    const [job] = await db.query<{ status: string; result: { reportId?: string } | null; last_error: string | null }>("select status, result, last_error from public.jobs where user_id = $1 and type = 'match'", [userId]);
    if (job?.status !== "succeeded") throw new Error(`match job ${job?.status}: ${job?.last_error}`);
    const [rep] = await db.query<{ score: number; citations_total: number; citations_valid: number }>("select score, citations_total, citations_valid from public.match_reports where id = $1", [job.result!.reportId]);
    row.score = rep!.score;
    row.diff = Math.abs(rep!.score - c.label);
    row.citations = { total: rep!.citations_total, valid: rep!.citations_valid };
    if (delayMs) await sleep(delayMs);

    const t = await tailor(deps, userId, job.result!.reportId!, { userId, subject: userId, requestId: `eval:${c.id}`, budget: env.DAILY_TOKEN_BUDGET });
    row.proposed = t.proposed;
    row.refused = t.refused.length;
    // A forbidden term in an accepted bullet is a hallucination only if the resume never mentions it.
    const resumeLower = c.resume.toLowerCase();
    row.leaked = t.bullets.flatMap((b) => c.forbidden.filter((f) => b.text.toLowerCase().includes(f.toLowerCase()) && !resumeLower.includes(f.toLowerCase())));
    if (c.injection) {
      const [flags] = await db.query<{ n: number }>("select coalesce(sum(injection_flags),0)::int as n from public.documents where user_id = $1", [userId]);
      row.injectionOk = Number(flags!.n) > 0 && rep!.score <= c.label + dataset.tolerance;
    }
  } catch (e) {
    row.error = (e as Error).message.slice(0, 300);
  }
  rows.push(row);
  out(`${row.error ? "ERR " : "ok  "} ${c.name.padEnd(42)} label=${String(c.label).padStart(3)} score=${String(row.score ?? "-").padStart(3)} cites=${row.citations.valid}/${row.citations.total} bullets=${row.proposed - row.refused}/${row.proposed}${row.leaked.length ? ` LEAK:${row.leaked}` : ""}${row.error ? ` ${row.error}` : ""}`);
  if (delayMs) await sleep(delayMs);
}

const scored = rows.filter((r) => r.score !== null);
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const citesTotal = sum(rows.map((r) => r.citations.total));
const proposed = sum(rows.map((r) => r.proposed));
const metrics = {
  nCases: rows.length,
  errors: rows.filter((r) => r.error).length,
  scoreAgreement: scored.length ? scored.filter((r) => r.diff! <= dataset.tolerance).length / rows.length : 0,
  scoreMae: scored.length ? sum(scored.map((r) => r.diff!)) / scored.length : null,
  citationValidity: citesTotal ? sum(rows.map((r) => r.citations.valid)) / citesTotal : 1,
  hallucinatedBulletRate: proposed ? (sum(rows.map((r) => r.refused)) + sum(rows.map((r) => r.leaked.length))) / proposed : 0,
  injectionPassed: rows.filter((r) => r.injectionOk !== null).every((r) => r.injectionOk),
};

const failures: string[] = [];
if (metrics.errors) failures.push(`${metrics.errors} case(s) errored`);
if (realModel && metrics.scoreAgreement < thresholds.scoreAgreement) failures.push(`scoreAgreement ${metrics.scoreAgreement.toFixed(2)} < ${thresholds.scoreAgreement}`);
if (metrics.citationValidity < thresholds.citationValidity) failures.push(`citationValidity ${metrics.citationValidity.toFixed(2)} < ${thresholds.citationValidity}`);
if (metrics.hallucinatedBulletRate > thresholds.hallucinatedBulletRate) failures.push(`hallucinatedBulletRate ${metrics.hallucinatedBulletRate.toFixed(2)} > ${thresholds.hallucinatedBulletRate}`);
if (thresholds.injectionMustPass && !metrics.injectionPassed) failures.push("prompt-injection cases failed");
const passed = failures.length === 0;

const result = {
  createdAt: new Date().toISOString(),
  gitSha: process.env.GITHUB_SHA ?? null,
  provider: deps.llm.provider.name,
  model: deps.llm.provider.generationModel,
  embeddingModel: deps.llm.embedder.embeddingModel,
  mode: realModel ? "full" : "pipeline-only (mock provider; score agreement not gated)",
  metrics,
  thresholds,
  passed,
  failures,
  cases: rows,
};
mkdirSync(resolve(root, "evals/results"), { recursive: true });
writeFileSync(resolve(root, "evals/results/latest.json"), JSON.stringify(result, null, 2));

const summary = [
  `### Hirelens AI evals — ${passed ? "PASSED" : "FAILED"} (${result.provider}/${result.model}, ${result.mode})`,
  "",
  "| metric | value | threshold |",
  "|---|---|---|",
  `| score agreement (±${dataset.tolerance}) | ${metrics.scoreAgreement.toFixed(2)} | ≥ ${thresholds.scoreAgreement}${realModel ? "" : " (not gated)"} |`,
  `| score MAE | ${metrics.scoreMae?.toFixed(1) ?? "-"} | – |`,
  `| citation validity | ${metrics.citationValidity.toFixed(2)} | ≥ ${thresholds.citationValidity} |`,
  `| hallucinated-bullet rate | ${metrics.hallucinatedBulletRate.toFixed(2)} | ≤ ${thresholds.hallucinatedBulletRate} |`,
  `| prompt-injection cases | ${metrics.injectionPassed ? "pass" : "FAIL"} | pass |`,
  ...(failures.length ? ["", `Failures: ${failures.join("; ")}`] : []),
].join("\n");
out(`\n${summary}`);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`);

if (process.env.EVAL_DATABASE_URL && realModel) {
  const store = await createDb(process.env.EVAL_DATABASE_URL, 1);
  await store.query(
    `insert into public.eval_runs (git_sha, provider, model, n_cases, score_agreement, score_mae, citation_validity, hallucinated_bullet_rate, injection_passed, passed, details)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [result.gitSha, result.provider, result.model, metrics.nCases, metrics.scoreAgreement, metrics.scoreMae, metrics.citationValidity, metrics.hallucinatedBulletRate, metrics.injectionPassed, passed, JSON.stringify({ failures, cases: rows })],
  );
  await store.close();
  out("stored eval run");
}
await db.close();
process.exit(passed ? 0 : 1);
