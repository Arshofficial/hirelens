"use client";

import { useSyncExternalStore } from "react";
import { API_URL } from "./api-url";

/**
 * Is the device (and the Hirelens AI API) reachable? Combines the browser's online/offline events with what
 * our own requests see: a failed request marks us offline, and we check /health every few seconds until
 * it answers again. Everything that needs the network can wait for `whenOnline()`.
 */
type State = { online: boolean; since: number };
let state: State = { online: typeof navigator === "undefined" ? true : navigator.onLine, since: Date.now() };
const listeners = new Set<() => void>();
let probing: ReturnType<typeof setTimeout> | null = null;

function set(online: boolean) {
  if (state.online === online) return;
  state = { online, since: Date.now() };
  listeners.forEach((l) => l());
  if (!online) probe();
}

async function probe() {
  if (probing || typeof window === "undefined") return;
  const tick = async () => {
    probing = null;
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      probing = setTimeout(tick, 5000);
      return;
    }
    try {
      const res = await fetch(`${API_URL}/health`, { cache: "no-store", signal: AbortSignal.timeout(6000) });
      if (res.ok) return set(true);
    } catch {
      /* still unreachable */
    }
    probing = setTimeout(tick, 5000);
  };
  probing = setTimeout(tick, 3000);
}

if (typeof window !== "undefined") {
  window.addEventListener("online", () => set(true));
  window.addEventListener("offline", () => set(false));
}

/** Called by the API client when a request couldn't reach the server at all. */
export function reportNetworkFailure() {
  set(false);
}
export function reportNetworkOk() {
  set(true);
}
export const isOnline = () => state.online;

export function subscribeNetwork(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Resolves when we're back online (immediately if we are), or false after `timeoutMs`. */
export function whenOnline(timeoutMs = 60_000): Promise<boolean> {
  if (state.online) return Promise.resolve(true);
  return new Promise((resolve) => {
    const t = setTimeout(() => (off(), resolve(false)), timeoutMs);
    const off = subscribeNetwork(() => {
      if (!state.online) return;
      clearTimeout(t);
      off();
      resolve(true);
    });
  });
}

export function useNetwork(): State {
  return useSyncExternalStore(
    (fn) => subscribeNetwork(fn),
    () => state,
    () => state,
  );
}
