import { serve } from "@hono/node-server";
import { createApp } from "./app.js";
import { createDb } from "./db/index.js";
import { migrate } from "./db/migrate.js";
import type { Deps } from "./deps.js";
import { loadEnv } from "./env.js";
import { createLogger } from "./lib/logger.js";
import { createProviders } from "./llm/index.js";
import { LlmService } from "./llm/service.js";
import { LocalStorage, SupabaseStorage, type Storage } from "./services/storage.js";
import { setJobTextStores } from "./pool/jobtext.js";
import { TeraboxStorage } from "./services/terabox.js";
import { opsConfigure, opsStoreFailed, opsTerabox } from "./services/ops-alerts.js";
import { Worker } from "./worker.js";
import { PoolIngestor } from "./pool/ingest.js";
import { createSources } from "./pool/sources.js";

const env = loadEnv();
const log = createLogger(env.LOG_LEVEL);
const db = await createDb(env.DATABASE_URL, env.DB_POOL_MAX);

// Embedded PGlite (local dev / e2e) migrates itself; production runs `npm run migrate` in the build step.
if (db.kind === "pglite") await migrate(db, (m) => log.info(m));

const { provider, embedder } = createProviders(env, log);
const llm = new LlmService(db, provider, embedder, { cacheTtlHours: env.CACHE_TTL_HOURS, timeoutMs: env.LLM_TIMEOUT_MS, globalDailyBudget: env.GLOBAL_DAILY_TOKEN_BUDGET }, log);
const storage =
  env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY ? new SupabaseStorage(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY) : new LocalStorage(env.LOCAL_STORAGE_DIR);

if (storage instanceof SupabaseStorage) await storage.ensureBucket().catch((e: Error) => log.warn({ err: e.message }, "storage_bucket_check_failed"));

let worker: Worker | null = null;
// Full job descriptions: gzip chunk files off the database disk. Terabox first (when its session is set),
// Supabase Storage (or local disk) as the fallback, so an expired Terabox session never loses a posting.
if (env.JOB_TEXT_STORE) {
  const list: { name: string; store: Storage }[] = [];
  if (env.TERABOX_NDUS && env.TERABOX_JSTOKEN && env.TERABOX_BDSTOKEN) {
    const tb = new TeraboxStorage({ ndus: env.TERABOX_NDUS, jsToken: env.TERABOX_JSTOKEN, bdstoken: env.TERABOX_BDSTOKEN, base: env.TERABOX_BASE, uploadHost: env.TERABOX_UPLOAD_HOST });
    list.push({ name: "tb", store: tb });
    // Check the session now and hourly; admins see a warning in the app when it has expired.
    const check = () =>
      void tb.ping().then((ok) => {
        opsTerabox(ok);
        if (!ok) log.warn("terabox_session_invalid: refresh TERABOX_NDUS/JSTOKEN/BDSTOKEN");
      });
    check();
    setInterval(check, 3600_000).unref();
  }
  const fallback =
    env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY ? new SupabaseStorage(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, "jobs") : new LocalStorage(`${env.LOCAL_STORAGE_DIR}/jobs`);
  if (fallback instanceof SupabaseStorage) await fallback.ensureBucket().catch((e: Error) => log.warn({ err: e.message }, "jobs_bucket_check_failed"));
  list.push({ name: "sb", store: fallback });
  let warned = 0;
  opsConfigure({ teraboxConfigured: list.some((s) => s.name === "tb"), pauseAtDbMb: env.POOL_PAUSE_AT_DB_MB });
  setJobTextStores(list, (name, err) => {
    opsStoreFailed(name, err.message);
    if (Date.now() - warned > 600_000) {
      warned = Date.now();
      log.warn({ store: name, err: err.message.slice(0, 200) }, "job_text_store_failed");
    }
  });
}
const deps: Deps = { env, db, llm, storage, log, kickWorker: () => worker?.kick() };
if (env.WORKER_ENABLED) {
  worker = new Worker(deps);
  worker.start();
}

// Job pool refresh: in-process timer while awake; pg_cron + pg_net hits /internal/pool/tick in production.
let embedTimer: NodeJS.Timeout | undefined;
let poolTimer: NodeJS.Timeout | null = null;
if (env.POOL_ENABLED) {
  const sources = createSources(env);
  // Sample (Test) postings only belong in the pool while the sample source is enabled.
  if (!sources.some((s) => s.key === "sample")) {
    const removed = await db.query(
      "delete from public.postings where source = 'sample' and id not in (select posting_id from public.documents where posting_id is not null) returning id",
    );
    await db.query("delete from public.source_cursors where source = 'sample'");
    if (removed.length) log.info({ removed: removed.length }, "pool_removed_sample_postings");
  }
  deps.pool = new PoolIngestor(deps, sources, {
    embedBatch: env.POOL_EMBED_BATCH,
    embedDailyLimit: env.POOL_EMBED_DAILY_LIMIT,
    maxAgeDays: env.POOL_MAX_AGE_DAYS,
    pauseAtDbMb: env.POOL_PAUSE_AT_DB_MB,
    budget: env.POOL_DAILY_TOKEN_BUDGET,
    sourcesPerTick: env.POOL_SOURCES_PER_TICK,
    callCaps: {
      "adzuna:": { day: env.ADZUNA_MAX_PER_DAY, week: env.ADZUNA_MAX_PER_WEEK, month: env.ADZUNA_MAX_PER_MONTH },
      "jooble:": { total: env.JOOBLE_MAX_CALLS },
    },
  });
  await deps.pool.reconcileEmbeddings().catch((e: Error) => log.warn({ err: e.message }, "reconcile_failed"));
  if (env.JOB_TEXT_STORE)
    await deps.pool
      .healTruncated()
      .then((n) => n && log.info({ sources: n }, "job_text_heal_scheduled"))
      .catch((e: Error) => log.warn({ err: e.message }, "job_text_heal_failed"));
  deps.kickWorker();
  // Refresh every POOL_TICK_MS; while catching up (new database, after downtime) every POOL_CATCHUP_MS,
  // so every source runs and free feeds load their older pages within an hour or two, not a day.
  const tick = async () => {
    await deps.pool!.tick().catch((e: Error) => log.error({ err: e.message }, "pool_tick_failed"));
    poolTimer = setTimeout(() => void tick(), deps.pool!.catchingUp ? env.POOL_CATCHUP_MS : env.POOL_TICK_MS);
    poolTimer.unref?.();
  };
  void tick();
  // Embed new postings in small batches between refreshes, so resume ranking covers the pool sooner.
  embedTimer = setInterval(() => void deps.pool!.embedBatch().catch(() => undefined), env.POOL_EMBED_MS);
  log.info({ sources: sources.map((s) => s.key), everyMs: env.POOL_TICK_MS }, "pool_enabled");
  // Keep the free Render API awake (so the in-process refresh keeps running): Supabase pg_cron pings /health.
  // No secret involved; set up here so a new database needs no manual SQL.
  if (env.PUBLIC_API_URL && env.NODE_ENV === "production") {
    const url = `${env.PUBLIC_API_URL.replace(/\/$/, "")}/health`;
    await db
      .exec(
        `create extension if not exists pg_net;
         create extension if not exists pg_cron;
         select cron.schedule('hirelens-keepawake', '*/10 * * * *', $c$select net.http_get(url := '${url.replace(/'/g, "")}', timeout_milliseconds := 30000)$c$);`,
      )
      .then(() => log.info({ url }, "keepawake_scheduled"))
      .catch((e: Error) => log.warn({ err: e.message }, "keepawake_not_scheduled"));
  }
}

const app = createApp(deps);
const server = serve({ fetch: app.fetch, port: env.PORT, hostname: "0.0.0.0" }, (info) =>
  log.info({ port: info.port, provider: provider.name, model: provider.generationModel, embed: embedder.embeddingModel, db: db.kind }, "api_listening"),
);

async function shutdown(signal: string) {
  log.info({ signal }, "shutting_down");
  server.close();
  if (poolTimer) clearInterval(poolTimer);
  if (embedTimer) clearInterval(embedTimer);
  await worker?.stop();
  await db.close();
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
