import type { ApiErrorBody, ErrorCode } from "@hirelens/shared";
import { getHomeChoice, timeZone } from "./home";

import { API_URL } from "./api-url";
import { reportNetworkFailure, reportNetworkOk, whenOnline } from "./network";
import { enqueue } from "./outbox";
export { API_URL };

export class ApiError extends Error {
  constructor(
    readonly code: ErrorCode | "NETWORK",
    message: string,
    readonly status: number,
    readonly requestId?: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

export type Auth = { token: string | null };

// After a long idle (laptop asleep, tab in the background) the sign-in token can expire before the
// browser gets to refresh it. On a 401 we ask for a fresh token once and retry, instead of showing
// "Invalid or expired session".
let refresher: (() => Promise<string | null>) | null = null;
export function setTokenRefresher(fn: (() => Promise<string | null>) | null) {
  refresher = fn;
}
let refreshing: Promise<string | null> | null = null;
async function freshToken(): Promise<string | null> {
  if (!refresher) return null;
  refreshing ??= refresher().finally(() => setTimeout(() => (refreshing = null), 1_000));
  return refreshing;
}

function headers(auth: Auth, extra: Record<string, string> = {}): Record<string, string> {
  const h: Record<string, string> = { ...extra };
  if (auth.token) h.authorization = `Bearer ${auth.token}`;
  // Location for ranking: the user's own choice, else the API falls back to resume, then this time zone.
  if (typeof window !== "undefined") {
    const tz = timeZone();
    if (tz) h["x-timezone"] = tz;
    const home = getHomeChoice();
    if (home) h["x-home-country"] = home;
  }
  return h;
}

/** Open one of the user's documents (original file) in a new tab. */
export async function openDocumentFile(auth: Auth, id: string): Promise<void> {
  // Open the tab first (inside the click), so pop-up blockers allow it; fill it once the file arrives.
  const tab = window.open("", "_blank");
  try {
    const res = await fetch(`${API_URL}/v1/documents/${id}/file`, { headers: headers(auth) });
    if (!res.ok) throw await toError(res);
    const url = URL.createObjectURL(await res.blob());
    if (tab) tab.location.href = url;
    else window.location.href = url;
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (e) {
    tab?.close();
    throw e;
  }
}

async function toError(res: Response): Promise<ApiError> {
  try {
    const body = (await res.json()) as ApiErrorBody;
    return new ApiError(body.error.code, body.error.message, res.status, body.error.requestId, body.error.details);
  } catch {
    // A non-JSON 5xx comes from a proxy in front of the API (it's restarting or waking up), not from the API itself.
    if (res.status >= 500) return new ApiError("NETWORK", "The server is restarting — try again in a moment.", res.status, res.headers.get("x-request-id") ?? undefined);
    return new ApiError("INTERNAL", `Request failed (${res.status})`, res.status, res.headers.get("x-request-id") ?? undefined);
  }
}

const OFFLINE_MSG = "You're offline. Your work is saved on this device; Hirelens AI will continue when you're back online.";

/**
 * JSON API call. If the network drops: reads wait for the connection (up to a minute) and retry by
 * themselves; writes marked `queue` are saved on this device and sent when the connection is back
 * (they resolve to undefined); other writes fail with a clear offline message.
 */
export async function api<T>(
  auth: Auth,
  path: string,
  init: { method?: string; body?: unknown; form?: FormData; queue?: boolean } = {},
  attempt = 0,
): Promise<T> {
  const method = init.method ?? (init.body || init.form ? "POST" : "GET");
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      headers: headers(auth, init.body ? { "content-type": "application/json" } : {}),
      body: init.form ?? (init.body ? JSON.stringify(init.body) : undefined),
    });
  } catch {
    reportNetworkFailure();
    if (init.queue && !init.form) {
      enqueue({ method, path, body: init.body });
      return undefined as T;
    }
    if (method === "GET" && attempt < 2 && (await whenOnline(60_000))) return api<T>(auth, path, init, attempt + 1);
    throw new ApiError("NETWORK", typeof navigator !== "undefined" && !navigator.onLine ? OFFLINE_MSG : "Can't reach Hirelens AI right now. Check your connection and try again.", 0);
  }
  reportNetworkOk();
  if (res.status === 401 && auth.token && attempt < 3) {
    const t = await freshToken();
    if (t && t !== auth.token) return api<T>({ token: t }, path, init, 3);
  }
  if (!res.ok) {
    // The server is restarting or overloaded: keep queued writes for later instead of losing them.
    if (init.queue && !init.form && (res.status >= 500 || res.status === 429)) {
      enqueue({ method, path, body: init.body });
      return undefined as T;
    }
    throw await toError(res);
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

/** POST (or GET when body is null) + parse a text/event-stream response. */
export async function apiStream(
  auth: Auth,
  path: string,
  body: unknown,
  onEvent: (event: string, data: unknown) => void,
  signal?: AbortSignal,
  retried = false,
): Promise<void> {
  const res = await fetch(`${API_URL}${path}`, {
    method: body === null ? "GET" : "POST",
    headers: headers(auth, body === null ? { accept: "text/event-stream" } : { "content-type": "application/json", accept: "text/event-stream" }),
    body: body === null ? undefined : JSON.stringify(body),
    signal,
  }).catch((e: Error) => {
    if (e.name === "AbortError") throw e;
    reportNetworkFailure();
    throw new ApiError("NETWORK", typeof navigator !== "undefined" && !navigator.onLine ? OFFLINE_MSG : "Can't reach Hirelens AI right now. Check your connection and try again.", 0);
  });
  reportNetworkOk();
  if (res.status === 401 && auth.token && !retried) {
    const t = await freshToken();
    if (t && t !== auth.token) return apiStream({ token: t }, path, body, onEvent, signal, true);
  }
  if (!res.ok || !res.body) throw await toError(res);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let idx: number;
    while ((idx = buf.indexOf("\n\n")) >= 0) {
      const block = buf.slice(0, idx);
      buf = buf.slice(idx + 2);
      let event = "message";
      const data: string[] = [];
      for (const line of block.split("\n")) {
        if (line.startsWith("event:")) event = line.slice(6).trim();
        else if (line.startsWith("data:")) data.push(line.slice(5).trimStart());
      }
      if (data.length) onEvent(event, JSON.parse(data.join("\n")));
    }
  }
}

/** Render free instances sleep when idle: ping /health until the API answers. */
export async function warmUp(onSlow: () => void, timeoutMs = 75_000): Promise<boolean> {
  const started = Date.now();
  let warned = false;
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetch(`${API_URL}/health`, { signal: AbortSignal.timeout(8_000) });
      if (res.ok) return true;
    } catch {
      /* still sleeping */
    }
    if (!warned && Date.now() - started > 2_500) {
      warned = true;
      onSlow();
    }
    await new Promise((r) => setTimeout(r, 2_500));
  }
  return false;
}

/** Send one change that waited offline. Returns the HTTP status, or 0 if the network is still down. */
export async function sendQueued(auth: Auth, item: { method: string; path: string; body?: unknown }): Promise<number> {
  try {
    const res = await fetch(`${API_URL}${item.path}`, {
      method: item.method,
      headers: headers(auth, item.body !== undefined ? { "content-type": "application/json" } : {}),
      body: item.body !== undefined ? JSON.stringify(item.body) : undefined,
    });
    reportNetworkOk();
    return res.status;
  } catch {
    reportNetworkFailure();
    return 0;
  }
}
