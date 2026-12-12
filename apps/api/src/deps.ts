import type { Db } from "./db/index.js";
import type { Env } from "./env.js";
import type { Logger } from "./lib/logger.js";
import type { LlmService } from "./llm/service.js";
import type { Storage } from "./services/storage.js";
import type { PoolIngestor } from "./pool/ingest.js";

export type Deps = {
  env: Env;
  db: Db;
  llm: LlmService;
  storage: Storage;
  log: Logger;
  /** Called after enqueue so the in-process worker picks the job up immediately. */
  kickWorker: () => void;
  /** Job-pool ingestor (absent when POOL_ENABLED=false). */
  pool?: PoolIngestor;
};
