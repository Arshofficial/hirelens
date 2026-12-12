import { EventEmitter } from "node:events";

/** In-process pub/sub: the pool ingestor announces new postings; SSE clients listen. */
export const poolEvents = new EventEmitter();
poolEvents.setMaxListeners(1000);

export type PoolChange = { total: number; inserted: number; at: string };
