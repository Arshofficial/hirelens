"use client";

import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { warmUp } from "@/lib/api";

// Shown under the splash only if the first load takes a while (free hosting sleeps when idle).
const SLOW_LINES = [
  "Waking up our servers — free hosting naps when it's quiet.",
  "Polishing the lenses…",
  "Lining up fresh job posts…",
  "Almost there. Thanks for waiting.",
];
const MIN_SPLASH_MS = 850; // long enough for the lenses to meet, short enough to feel instant
const RETRY_S = 15;

function hideSplash() {
  const el = document.getElementById("hl-splash");
  if (!el || el.classList.contains("hl-out")) return;
  const wait = Math.max(0, MIN_SPLASH_MS - performance.now());
  setTimeout(() => el.classList.add("hl-out"), wait);
}

function setLine(text: string) {
  const msg = document.getElementById("hl-splash-msg");
  if (!msg) return;
  msg.style.opacity = "0";
  setTimeout(() => {
    msg.textContent = text;
    msg.style.opacity = "1";
  }, 200);
}

/**
 * Fades out the first-load splash once the app is ready. On the main app the API must answer first;
 * if it can't be reached (or the device is offline) the splash gives way to a friendly "lost focus" screen
 * that retries on its own.
 */
export function SplashGate() {
  const path = usePathname();
  const needsApi = path === "/" || path === "";
  const [down, setDown] = useState<null | "offline" | "server">(null);
  const started = useRef(false);

  const check = useCallback(async (timeoutMs: number) => {
    if (!navigator.onLine) return setDown("offline");
    let i = 0;
    const timer = setInterval(() => setLine(SLOW_LINES[i++ % SLOW_LINES.length]!), 3_000);
    const ok = await warmUp(() => setLine(SLOW_LINES[i++ % SLOW_LINES.length]!), timeoutMs);
    clearInterval(timer);
    hideSplash();
    setDown(ok ? null : navigator.onLine ? "server" : "offline");
  }, []);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (!needsApi) return hideSplash();
    void check(60_000);
  }, [needsApi, check]);

  if (!down) return null;
  return <DownScreen kind={down} onRetry={() => check(20_000)} />;
}

export function DownScreen({ kind, onRetry }: { kind: "offline" | "server"; onRetry: () => Promise<void> }) {
  const [left, setLeft] = useState(RETRY_S);
  const [busy, setBusy] = useState(false);

  const retry = useCallback(async () => {
    setBusy(true);
    await onRetry();
    setBusy(false);
    setLeft(RETRY_S);
  }, [onRetry]);

  useEffect(() => {
    if (kind === "offline") {
      const on = () => void retry();
      window.addEventListener("online", on);
      return () => window.removeEventListener("online", on);
    }
    if (busy) return;
    const t = setInterval(() => setLeft((s) => (s <= 1 ? 0 : s - 1)), 1_000);
    return () => clearInterval(t);
  }, [kind, busy, retry]);

  useEffect(() => {
    if (kind === "server" && left === 0 && !busy) void retry();
  }, [left, kind, busy, retry]);

  const offline = kind === "offline";
  return (
    <div className="hl-down" role="alert">
      <div className="flex max-w-sm flex-col items-center gap-5 text-center">
        <svg viewBox="0 0 64 40" width="104" height="65" aria-hidden="true">
          <circle className="hl-drift-l" cx="25" cy="20" r="14" fill="none" stroke="rgba(255,255,255,0.45)" strokeWidth="2" />
          <circle className="hl-drift-r" cx="39" cy="20" r="14" fill="none" stroke="rgba(255,255,255,0.85)" strokeWidth="2" />
        </svg>
        <div className="space-y-2">
          <h1 className="text-xl font-semibold tracking-tight text-zinc-50">
            {offline ? "You're offline." : "We've lost focus for a moment."}
          </h1>
          <p className="text-sm leading-relaxed text-zinc-400">
            {offline
              ? "Connect to the internet and Hirelens AI picks up right where you left off. Nothing you saved is lost."
              : "Hirelens AI can't reach its servers right now. We're retrying on our own — your resume, chats and applications are safe."}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void retry()}
          disabled={busy}
          className="rounded-full bg-white px-5 py-2 text-sm font-medium text-zinc-900 transition hover:bg-zinc-200 disabled:opacity-60"
        >
          {busy ? "Checking…" : "Try now"}
        </button>
        <p className="text-xs text-zinc-500" aria-live="polite">
          {offline ? "Waiting for a connection…" : busy ? "Reconnecting…" : `Trying again in ${left}s`}
        </p>
      </div>
    </div>
  );
}
