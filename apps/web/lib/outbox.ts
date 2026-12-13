"use client";

/**
 * Changes made while offline (saving or deleting a chat, marking a job applied, …) wait here, on this
 * device, and are sent in order once the connection is back. Every queued call is idempotent, so sending
 * one twice is harmless; a newer change to the same thing replaces an older one still waiting.
 */
export type OutboxItem = { id: string; method: string; path: string; body?: unknown; at: number };
const KEY = "hirelens.outbox.v1";
const listeners = new Set<() => void>();

export function pending(): OutboxItem[] {
  try {
    return JSON.parse(window.localStorage.getItem(KEY) ?? "[]") as OutboxItem[];
  } catch {
    return [];
  }
}
function save(items: OutboxItem[]) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(items.slice(-200)));
  } catch {
    /* storage full: the change stays in memory for this session only */
  }
  listeners.forEach((l) => l());
}
export function subscribeOutbox(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function enqueue(item: { method: string; path: string; body?: unknown }) {
  // PUT/DELETE/PATCH of the same thing: only the latest matters (a delete also cancels a pending save).
  const target = (p: string) => p.split("?")[0];
  const rest = pending().filter((x) => !(target(x.path) === target(item.path) && item.method !== "POST"));
  save([...rest, { ...item, id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, at: Date.now() }]);
}

let flushing = false;
/**
 * Send waiting changes, oldest first. Stops at the first network failure (still offline) and keeps the rest.
 * `send` returns the HTTP status, or 0 when the network failed.
 */
export async function flushOutbox(send: (item: OutboxItem) => Promise<number>): Promise<number> {
  if (flushing) return 0;
  flushing = true;
  let sent = 0;
  try {
    for (const item of pending()) {
      const status = await send(item);
      if (status === 0 || status >= 500 || status === 429) break; // try again later
      // Done, or refused for good (e.g. 404/409: the thing was deleted elsewhere): either way, drop it.
      save(pending().filter((x) => x.id !== item.id));
      sent++;
    }
  } finally {
    flushing = false;
  }
  return sent;
}
