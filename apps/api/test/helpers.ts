import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../src/app.js";
import { createDb } from "../src/db/index.js";
import { migrate } from "../src/db/migrate.js";
import type { Deps } from "../src/deps.js";
import { loadEnv } from "../src/env.js";
import { createLogger } from "../src/lib/logger.js";
import { MockProvider } from "../src/llm/mock.js";
import { LlmService } from "../src/llm/service.js";
import { LocalStorage } from "../src/services/storage.js";
import { Worker } from "../src/worker.js";

export const USER_A = "11111111-1111-4111-8111-111111111111";
export const USER_B = "22222222-2222-4222-8222-222222222222";
export const auth = (id: string) => ({ authorization: `Bearer dev:${id}:test@example.com` });

export async function setup(overrides: Record<string, string> = {}) {
  const env = loadEnv({
    NODE_ENV: "test",
    DATABASE_URL: "pglite://memory",
    AUTH_MODE: "dev",
    LLM_PROVIDER: "mock",
    LOG_LEVEL: "silent",
    WORKER_ENABLED: "false",
    JOB_BACKOFF_BASE_MS: "100",
    ...overrides,
  });
  const log = createLogger(env.LOG_LEVEL);
  const db = await createDb(env.DATABASE_URL);
  await migrate(db);
  const mock = new MockProvider(env.EMBEDDING_DIM);
  const llm = new LlmService(db, mock, mock, { cacheTtlHours: env.CACHE_TTL_HOURS, timeoutMs: 5000, globalDailyBudget: env.GLOBAL_DAILY_TOKEN_BUDGET }, log);
  const storage = new LocalStorage(mkdtempSync(join(tmpdir(), "hirelens-")));
  const deps: Deps = { env, db, llm, storage, log, kickWorker: () => undefined };
  const worker = new Worker(deps);
  const app = createApp(deps);
  const drain = async () => {
    for (let i = 0; i < 20 && (await worker.runOnce()); i++);
  };
  return { env, db, deps, app, worker, drain };
}

export const RESUME = `Test Resume – Demo Candidate
Full-stack developer with 4 years of experience.
Experience
- Built React and TypeScript dashboards used by recruitment operations teams in the US and India.
- Developed Node.js REST APIs with Express and PostgreSQL, adding indexes that cut query time by 40%.
- Deployed services on Azure App Service with GitHub Actions CI pipelines.
- Wrote unit tests with Jest and end-to-end tests with Playwright.
Skills: React, TypeScript, Node.js, SQL, PostgreSQL, Azure, Docker`;

export const JD = `Test JD – Senior Frontend Engineer
Requirements
- 3+ years of experience with React and TypeScript
- Experience building Node.js APIs with PostgreSQL
- CI/CD with GitHub Actions
- Experience with Kubernetes in production
Nice to have
- Experience with GraphQL
- Familiarity with Azure cloud`;
