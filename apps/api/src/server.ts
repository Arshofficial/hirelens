import { serve } from "@hono/node-server";
import { createApp } from "./app.js";
import { createDb } from "./db/index.js";
import { migrate } from "./db/migrate.js";
import type { Deps } from "./deps.js";
import { loadEnv } from "./env.js";
import { createLogger } from "./lib/logger.js";
import { createProviders } from "./llm/index.js";
import { LlmService } from "./llm/service.js";
import { LocalStorage, SupabaseStorage } from "./services/storage.js";
import { Worker } from "./worker.js";

const env = loadEnv();
const log = createLogger(env.LOG_LEVEL);
const db = await createDb(env.DATABASE_URL, env.DB_POOL_MAX);

// Embedded PGlite (local dev / e2e) migrates itself; production runs `npm run migrate` in the build step.
if (db.kind === "pglite") await migrate(db, (m) => log.info(m));

const { provider, embedder } = createProviders(env);
const llm = new LlmService(db, provider, embedder, { cacheTtlHours: env.CACHE_TTL_HOURS, timeoutMs: env.LLM_TIMEOUT_MS }, log);
const storage =
  env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY ? new SupabaseStorage(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY) : new LocalStorage(env.LOCAL_STORAGE_DIR);

if (storage instanceof SupabaseStorage) await storage.ensureBucket().catch((e: Error) => log.warn({ err: e.message }, "storage_bucket_check_failed"));

let worker: Worker | null = null;
const deps: Deps = { env, db, llm, storage, log, kickWorker: () => worker?.kick() };
if (env.WORKER_ENABLED) {
  worker = new Worker(deps);
  worker.start();
}

const app = createApp(deps);
const server = serve({ fetch: app.fetch, port: env.PORT, hostname: "0.0.0.0" }, (info) =>
  log.info({ port: info.port, provider: provider.name, model: provider.generationModel, embed: embedder.embeddingModel, db: db.kind }, "api_listening"),
);

async function shutdown(signal: string) {
  log.info({ signal }, "shutting_down");
  server.close();
  await worker?.stop();
  await db.close();
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
