import { createDb } from "../src/db/index.js";
import { migrate } from "../src/db/migrate.js";
import type { Deps } from "../src/deps.js";
import { loadEnv } from "../src/env.js";
import { createLogger } from "../src/lib/logger.js";
import { createProviders } from "../src/llm/index.js";
import { LlmService } from "../src/llm/service.js";
import { LocalStorage, SupabaseStorage } from "../src/services/storage.js";
import { Worker } from "../src/worker.js";

/** Build the same dependency graph as the server, for scripts (seed, evals). */
export async function bootstrap(overrides: Record<string, string> = {}) {
  const env = loadEnv({ ...process.env, WORKER_ENABLED: "false", ...overrides });
  const log = createLogger(env.LOG_LEVEL);
  const db = await createDb(env.DATABASE_URL, env.DB_POOL_MAX);
  await migrate(db);
  const { provider, embedder } = createProviders(env, log);
  const llm = new LlmService(db, provider, embedder, { cacheTtlHours: env.CACHE_TTL_HOURS, timeoutMs: env.LLM_TIMEOUT_MS }, log);
  const storage =
    env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY ? new SupabaseStorage(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY) : new LocalStorage(env.LOCAL_STORAGE_DIR);
  const deps: Deps = { env, db, llm, storage, log, kickWorker: () => undefined };
  const worker = new Worker(deps);
  const drain = async (max = 200) => {
    for (let i = 0; i < max && (await worker.runOnce()); i++);
  };
  return { env, db, deps, worker, drain, log };
}

/** Insert a text document and enqueue its ingest job (scripts only; the API path uses uploads). */
export async function addTextDoc(deps: Deps, userId: string, kind: "resume" | "jd", title: string, text: string, isDemo = false) {
  const { sha256 } = await import("../src/lib/text.js");
  const { enqueue } = await import("../src/services/queue.js");
  const [doc] = await deps.db.query<{ id: string }>(
    `insert into public.documents (user_id, kind, title, source, raw_text, content_hash, is_demo)
     values ($1,$2,$3,'paste',$4,$5,$6) returning id`,
    [userId, kind, title, text, sha256(text), isDemo],
  );
  await enqueue(deps.db, { userId, type: "ingest", payload: { documentId: doc!.id }, idempotencyKey: `ingest:${doc!.id}` });
  return doc!.id;
}
