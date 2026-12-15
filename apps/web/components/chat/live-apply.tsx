"use client";

import { ArrowLeft, Check, Keyboard, Loader2, RefreshCw, Sparkles, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { LiveSessionDto } from "@hirelens/shared";
import { Button } from "@/components/ui/button";
import { ApiError, api } from "@/lib/api";
import { useSession } from "@/lib/session";

type Field = { value: string; multiline: boolean; secret: boolean } | null;
type Phase = { kind: "starting" } | { kind: "live" } | { kind: "ended"; reason: string } | { kind: "error"; message: string };

/**
 * Live Apply: the employer's form, opened and filled in Hirelens AI's cloud browser, shown live here.
 * Taps and typing go to that page; Hirelens AI never presses Submit — the user does.
 */
export function LiveApply({ applicationId, company, onClose, onApplied }: { applicationId: string; company: string; onClose: () => void; onApplied: () => void }) {
  const { auth } = useSession();
  const [phase, setPhase] = useState<Phase>({ kind: "starting" });
  const [status, setStatus] = useState<{ filled: string[]; resume: boolean; provider?: string }>({ filled: [], resume: false });
  const [field, setField] = useState<Field>(null);
  const [draft, setDraft] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [frame, setFrame] = useState<string | null>(null);
  const [resumeKind, setResumeKind] = useState<"tailored" | "original" | null>(null);
  const [clock, setClock] = useState<{ segmentEndsAt: number; endsAt: number } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const ws = useRef<WebSocket | null>(null);
  const img = useRef<HTMLImageElement>(null);
  const size = useRef({ width: 390, height: 780 });
  const typing = useRef<ReturnType<typeof setTimeout> | null>(null);

  const send = useCallback((m: Record<string, unknown>) => {
    if (ws.current?.readyState === WebSocket.OPEN) ws.current.send(JSON.stringify(m));
  }, []);

  useEffect(() => {
    let cancelled = false;
    let last: string | null = null;
    const phone = window.innerWidth < 768;
    size.current = phone
      ? { width: Math.round(Math.min(430, Math.max(360, window.innerWidth))), height: Math.round(Math.min(900, Math.max(600, window.innerHeight - 150))) }
      : { width: 1024, height: 700 };
    void (async () => {
      try {
        const s = await api<LiveSessionDto>(auth, `/v1/applications/${applicationId}/live`, { body: { viewport: { ...size.current, mobile: phone } } });
        if (cancelled) return;
        setResumeKind(s.resume);
        const sock = new WebSocket(s.streamUrl);
        sock.binaryType = "blob";
        ws.current = sock;
        sock.onopen = () => setPhase({ kind: "live" });
        sock.onmessage = (e) => {
          if (typeof e.data !== "string") {
            const url = URL.createObjectURL(e.data as Blob);
            setFrame(url);
            if (last) URL.revokeObjectURL(last);
            last = url;
            return;
          }
          const m = JSON.parse(e.data) as { t: string; filled?: string[]; resume?: boolean; provider?: string; field?: Field; text?: string; reason?: string; segmentEndsAt?: number; endsAt?: number };
          if (m.t === "clock" && m.segmentEndsAt && m.endsAt) setClock({ segmentEndsAt: m.segmentEndsAt, endsAt: m.endsAt });
          if (m.t === "status") setStatus({ filled: m.filled ?? [], resume: Boolean(m.resume), provider: m.provider });
          if (m.t === "focus") {
            setField(m.field ?? null);
            setDraft(m.field?.value ?? "");
          }
          if (m.t === "notice") setNotice(m.text ?? null);
          if (m.t === "ended") setPhase({ kind: "ended", reason: m.reason ?? "Session ended" });
        };
        sock.onclose = () => setPhase((p) => (p.kind === "live" || p.kind === "starting" ? { kind: "ended", reason: "Connection closed" } : p));
      } catch (e) {
        if (!cancelled) setPhase({ kind: "error", message: e instanceof ApiError ? e.message : "Couldn't open the employer's site right now." });
      }
    })();
    return () => {
      cancelled = true;
      ws.current?.close();
      if (last) URL.revokeObjectURL(last);
    };
  }, [auth, applicationId]);

  useEffect(() => {
    if (phase.kind !== "live") return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [phase.kind]);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && !field && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose, field]);

  // Taps go through as taps; a drag scrolls the page.
  const drag = useRef<{ x: number; y: number; lastY: number; moved: boolean } | null>(null);
  const toPage = (clientX: number, clientY: number) => {
    const r = img.current!.getBoundingClientRect();
    return { x: ((clientX - r.left) * size.current.width) / r.width, y: ((clientY - r.top) * size.current.height) / r.height, scale: size.current.height / r.height };
  };
  const onPointerDown = (e: React.PointerEvent) => {
    drag.current = { x: e.clientX, y: e.clientY, lastY: e.clientY, moved: false };
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    if (Math.abs(e.clientY - d.y) > 8 || Math.abs(e.clientX - d.x) > 8) d.moved = true;
    if (d.moved && Math.abs(e.clientY - d.lastY) > 12) {
      send({ t: "scroll", dy: (d.lastY - e.clientY) * toPage(e.clientX, e.clientY).scale });
      d.lastY = e.clientY;
    }
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d || d.moved) return;
    const p = toPage(e.clientX, e.clientY);
    send({ t: "tap", x: Math.round(p.x), y: Math.round(p.y) });
  };

  const type = (v: string) => {
    setDraft(v);
    if (typing.current) clearTimeout(typing.current);
    typing.current = setTimeout(() => send({ t: "text", value: v }), 250);
  };

  const filledCount = status.filled.length;
  const mmss = (ms: number) => {
    const sec = Math.max(0, Math.floor(ms / 1000));
    return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
  };
  const slotLeft = clock ? clock.segmentEndsAt - now : 0;
  const totalLeft = clock ? clock.endsAt - now : 0;

  return (
    <div role="dialog" aria-modal="true" aria-label="Live Apply" className="hl-fade fixed inset-0 z-[60] flex flex-col bg-black/95 text-zinc-100">
      <header className="flex items-center gap-2 border-b border-white/10 px-3 py-2">
        <Sparkles className="size-4 text-indigo-300" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">
            Live Apply · {company} <span className="ml-1 rounded bg-indigo-500/20 px-1.5 py-0.5 text-[10px] text-indigo-200">beta</span>
          </p>
          <p className="truncate text-[11px] text-zinc-400" aria-live="polite">
            {phase.kind === "live" ? `Filled ${filledCount} field${filledCount === 1 ? "" : "s"}${status.resume ? ` · ${resumeKind === "original" ? "Your" : "Hirelens AI"} resume attached` : ""}` : phase.kind === "starting" ? "Opening the employer's site…" : ""}
          </p>
        </div>
        {phase.kind === "live" && (
          <>
            <button type="button" onClick={() => send({ t: "back" })} aria-label="Back" className="rounded-md p-2 hover:bg-white/10">
              <ArrowLeft className="size-4" aria-hidden="true" />
            </button>
            <button type="button" onClick={() => send({ t: "refill" })} aria-label="Fill again" className="rounded-md p-2 hover:bg-white/10">
              <RefreshCw className="size-4" aria-hidden="true" />
            </button>
          </>
        )}
        <button type="button" onClick={onClose} aria-label="Close Live Apply" className="rounded-md p-2 hover:bg-white/10">
          <X className="size-4" aria-hidden="true" />
        </button>
      </header>

      {(phase.kind === "starting" || phase.kind === "live") && (
        <div role="timer" aria-label="Live Apply time left" className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 px-3 py-1.5 text-[11px] ${clock && slotLeft <= 30_000 ? "bg-amber-500/20 text-amber-100" : "bg-indigo-500/15 text-indigo-100"}`}>
          <span>
            <strong>Test mode:</strong> 2 min per browser · backup extends to 5 min
          </span>
          {clock && (
            <span className="font-mono tabular-nums">
              {clock.segmentEndsAt < clock.endsAt ? `${mmss(slotLeft)} on this browser · ` : ""}
              {mmss(totalLeft)} total
            </span>
          )}
        </div>
      )}

      <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-2">
        {phase.kind === "starting" && (
          <div className="max-w-xs space-y-2 text-center text-sm text-zinc-300">
            <Loader2 className="mx-auto size-6 animate-spin text-indigo-300" aria-hidden="true" />
            <p>Opening the employer&apos;s site and filling it in…</p>
            <p className="text-xs text-zinc-500">The first start can take about a minute.</p>
          </div>
        )}
        {(phase.kind === "error" || phase.kind === "ended") && (
          <div className="max-w-xs space-y-3 text-center text-sm">
            <p className="text-zinc-200">{phase.kind === "error" ? phase.message : `Live Apply ended: ${phase.reason}.`}</p>
            <Button size="sm" variant="outline" onClick={onClose}>
              Back to Hirelens AI
            </Button>
          </div>
        )}
        {phase.kind === "live" && frame && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            ref={img}
            src={frame}
            alt="The employer's application page"
            draggable={false}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onWheel={(e) => send({ t: "scroll", dy: e.deltaY })}
            className="max-h-full max-w-full touch-none rounded-md bg-white object-contain select-none"
          />
        )}
        {phase.kind === "live" && !frame && <Loader2 className="size-6 animate-spin text-indigo-300" aria-label="Loading the page" />}
        {notice && (
          <button type="button" onClick={() => setNotice(null)} className="absolute top-3 left-1/2 -translate-x-1/2 rounded-full bg-zinc-800 px-3 py-1.5 text-xs text-zinc-100 shadow">
            {notice}
          </button>
        )}
      </div>

      {phase.kind === "live" && field && (
        <div className="border-t border-white/10 bg-zinc-950 p-2">
          <label className="mb-1 flex items-center gap-1.5 text-[11px] text-zinc-400" htmlFor="live-field">
            <Keyboard className="size-3.5" aria-hidden="true" /> Typing into the selected field
          </label>
          <div className="flex items-end gap-2">
            {field.multiline ? (
              <textarea id="live-field" autoFocus rows={3} value={draft} onChange={(e) => type(e.target.value)} className="min-w-0 flex-1 rounded-md bg-white/10 px-2 py-1.5 text-sm outline-none" />
            ) : (
              <input
                id="live-field"
                autoFocus
                type={field.secret ? "password" : "text"}
                value={draft}
                onChange={(e) => type(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    send({ t: "text", value: draft });
                    send({ t: "key", key: "Tab" });
                  }
                }}
                className="min-w-0 flex-1 rounded-md bg-white/10 px-2 py-2 text-sm outline-none"
              />
            )}
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                send({ t: "text", value: draft });
                setField(null);
              }}
            >
              Done
            </Button>
          </div>
        </div>
      )}

      <footer className="flex flex-wrap items-center gap-2 border-t border-white/10 px-3 py-2">
        <p className="min-w-0 flex-1 text-[11px] leading-snug text-zinc-400">Hirelens AI never submits for you. Check every field, then tap the site&apos;s Submit button.</p>
        {phase.kind === "live" && (
          <Button size="sm" onClick={onApplied}>
            <Check aria-hidden="true" /> I submitted it
          </Button>
        )}
      </footer>
    </div>
  );
}
