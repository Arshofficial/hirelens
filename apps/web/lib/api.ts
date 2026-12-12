import type { ApiErrorBody, ErrorCode } from "@hirelens/shared";
import { getHomeChoice, timeZone } from "./home";

/**
 * API base URL. Set NEXT_PUBLIC_API_URL in production. In `next dev` it defaults to the same-origin
 * /hl-api proxy, so the app also works from other devices on the same Wi-Fi (http://<your-mac-ip>:3000).
 */
export const API_URL = (
  // In `next dev` always use the same-origin proxy: a URL like http://localhost:8787 baked in from an
  // older env would point other devices at themselves.
  process.env.NODE_ENV === "development"
    ? "/hl-api"
    : process.env.NEXT_PUBLIC_API_URL ||
      (typeof window !== "undefined" ? `${window.location.protocol}//${window.location.hostname}:8787` : "http://localhost:8787")
).replace(/\/$/, "");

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

export async function api<T>(auth: Auth, path: string, init: { method?: string; body?: unknown; form?: FormData } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method: init.method ?? (init.body || init.form ? "POST" : "GET"),
      headers: headers(auth, init.body ? { "content-type": "application/json" } : {}),
      body: init.form ?? (init.body ? JSON.stringify(init.body) : undefined),
    });
  } catch {
    throw new ApiError("NETWORK", "Can't reach the API. It may be waking up — try again in a few seconds.", 0);
  }
  if (!res.ok) throw await toError(res);
  return (res.status === 204 ? undefined : await res.json()) as T;
}

/** POST (or GET when body is null) + parse a text/event-stream response. */
export async function apiStream(
  auth: Auth,
  path: string,
  body: unknown,
  onEvent: (event: string, data: unknown) => void,
  signal?: AbortSignal,
): Promise<void> {
  const res = await fetch(`${API_URL}${path}`, {
    method: body === null ? "GET" : "POST",
    headers: headers(auth, body === null ? { accept: "text/event-stream" } : { "content-type": "application/json", accept: "text/event-stream" }),
    body: body === null ? undefined : JSON.stringify(body),
    signal,
  }).catch((e: Error) => {
    if (e.name === "AbortError") throw e;
    throw new ApiError("NETWORK", "Can't reach the API. It may be waking up — try again in a few seconds.", 0);
  });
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
