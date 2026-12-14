"use client";

import { ArrowDownLeft, ArrowDownRight, ArrowUpLeft, ArrowUpRight, Hand } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import clsx from "clsx";
import { STEPS, type Marker } from "@/lib/walkthrough";

const AUTO_MS = 7000;

/** Which side of the dot the label sits on: below when near the top edge, left when near the right edge. */
function placement(m: Marker) {
  if (m.side) return { below: m.side[0] === "b", left: m.side[1] === "l" };
  return { below: m.y < 22, left: m.x > 58 };
}

function MarkerPin({ m, i }: { m: Marker; i: number }) {
  const { below, left } = placement(m);
  const Arrow = below ? (left ? ArrowUpRight : ArrowUpLeft) : left ? ArrowDownRight : ArrowDownLeft;
  return (
    <div className="pointer-events-none absolute" style={{ left: `${m.x}%`, top: `${m.y}%` }}>
      {/* the dot */}
      <span className="absolute -translate-x-1/2 -translate-y-1/2">
        <span className="marker-ping absolute inset-0 rounded-full bg-[#a78bfa]" />
        <span className="relative grid size-5 place-items-center rounded-full border border-white/70 bg-[#7c3aed] font-mono text-[10px] font-semibold text-white shadow-[0_0_0_4px_rgba(124,58,237,0.25)]">
          {i + 1}
        </span>
      </span>
      {/* the hand, for things you press */}
      {m.kind === "tap" && (
        <Hand className="marker-hand absolute top-1 left-1 size-6 fill-white text-[#111] drop-shadow-[0_2px_4px_rgba(0,0,0,0.6)]" aria-hidden="true" />
      )}
      {/* the label (desktop); phones get the numbered list under the picture */}
      <span
        className={clsx(
          "label-in absolute hidden items-center gap-1.5 whitespace-nowrap rounded-full border border-white/15 bg-[#0b0b10]/90 px-2.5 py-1 text-[11px] font-medium text-white shadow-lg backdrop-blur md:inline-flex lg:text-xs",
          below ? "top-5" : "bottom-5",
          left ? "right-3 flex-row-reverse" : "left-3",
        )}
        style={{ ["--d" as string]: `${180 + i * 140}ms` }}
      >
        <Arrow className="size-3.5 shrink-0 text-[#c4b5fd]" aria-hidden="true" />
        {m.label}
      </span>
    </div>
  );
}

export function Walkthrough() {
  const [i, setI] = useState(0);
  const [auto, setAuto] = useState(true);
  const [hover, setHover] = useState(false);
  const [visible, setVisible] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const step = STEPS[i]!;

  const go = useCallback((n: number, byUser = true) => {
    setI((n + STEPS.length) % STEPS.length);
    if (byUser) setAuto(false);
  }, []);

  // Only auto-advance while the section is on screen, not hovered, and motion is allowed.
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setVisible(Boolean(e?.isIntersecting)), { threshold: 0.35 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.dataset.motion === "still";
    if (!auto || hover || !visible || still) return;
    const t = setTimeout(() => go(i + 1, false), AUTO_MS);
    return () => clearTimeout(t);
  }, [auto, hover, visible, i, go]);

  // Warm the next picture so switching is instant.
  useEffect(() => {
    const next = STEPS[(i + 1) % STEPS.length]!;
    const img = new Image();
    img.src = next.img;
  }, [i]);

  const onKey = (e: React.KeyboardEvent) => {
    const k = e.key;
    if (k !== "ArrowDown" && k !== "ArrowUp" && k !== "ArrowRight" && k !== "ArrowLeft" && k !== "Home" && k !== "End") return;
    e.preventDefault();
    const n = k === "Home" ? 0 : k === "End" ? STEPS.length - 1 : i + (k === "ArrowDown" || k === "ArrowRight" ? 1 : -1);
    const to = (n + STEPS.length) % STEPS.length;
    go(to);
    tabs.current[to]?.focus();
  };

  return (
    <div ref={root} className="grid gap-8 lg:grid-cols-[300px_1fr] lg:gap-10" onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
      {/* steps */}
      <div role="tablist" aria-label="Walkthrough steps" aria-orientation="vertical" onKeyDown={onKey} className="-mx-5 flex snap-x gap-2 overflow-x-auto px-5 pb-1 lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0">
        {STEPS.map((s, n) => {
          const on = n === i;
          return (
            <button
              key={s.id}
              ref={(el) => {
                tabs.current[n] = el;
              }}
              role="tab"
              id={`wt-tab-${s.id}`}
              aria-selected={on}
              aria-controls="wt-panel"
              tabIndex={on ? 0 : -1}
              onClick={() => go(n)}
              className={clsx(
                "group relative min-w-[200px] snap-start overflow-hidden rounded-xl border px-4 py-3 text-left transition-colors duration-300 lg:min-w-0",
                on ? "border-border bg-card" : "border-transparent hover:bg-card/60",
              )}
            >
              <span className="flex items-baseline gap-3">
                <span className={clsx("font-mono text-[11px] tracking-widest", on ? "text-ring" : "text-muted-foreground")}>{s.n}</span>
                <span className={clsx("text-sm font-medium", on ? "text-foreground" : "text-muted-foreground group-hover:text-foreground")}>{s.title}</span>
              </span>
              {on && <span className="label-in mt-1 block pl-[30px] text-xs text-muted-foreground">{s.action}</span>}
              {/* progress line while auto-playing */}
              {on && auto && !hover && visible && (
                <span key={`p-${i}`} className="absolute inset-x-0 bottom-0 h-px origin-left bg-gradient-to-r from-[#7c3aed] via-[#06b6d4] to-[#10b981]" style={{ animation: `wt-progress ${AUTO_MS}ms linear both` }} />
              )}
            </button>
          );
        })}
      </div>

      {/* picture */}
      <div id="wt-panel" role="tabpanel" aria-labelledby={`wt-tab-${step.id}`}>
        <div className="hl-rim rounded-2xl [--hl-r:16px]">
          <div className="overflow-hidden rounded-2xl border border-border bg-[#050507]">
            {/* window chrome */}
            <div className="flex items-center gap-2 border-b border-white/10 px-4 py-2.5">
              <span className="size-2.5 rounded-full bg-white/15" />
              <span className="size-2.5 rounded-full bg-white/15" />
              <span className="size-2.5 rounded-full bg-white/15" />
              <span className="ml-3 truncate font-mono text-[11px] text-white/45">hirelens · {step.title.toLowerCase()}</span>
            </div>
            <div key={step.id} className="shot-in relative aspect-[16/10]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={step.img} alt={step.alt} className="absolute inset-0 size-full object-cover" loading={i === 0 ? "eager" : "lazy"} decoding="async" />
              {step.markers.map((m, n) => (
                <MarkerPin key={`${step.id}-${n}`} m={m} i={n} />
              ))}
            </div>
          </div>
        </div>

        <div className="mt-6 grid gap-4 md:grid-cols-[1fr_auto] md:items-start">
          <div>
            <p className="text-lg font-medium tracking-tight">{step.action}</p>
            <p className="mt-1 max-w-xl text-sm text-muted-foreground">{step.body}</p>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={() => go(i - 1)} className="h-9 rounded-full border border-border px-4 text-sm text-muted-foreground hover:bg-accent hover:text-foreground">
              Back
            </button>
            <button type="button" onClick={() => go(i + 1)} className="h-9 rounded-full bg-cta px-4 text-sm font-medium text-cta-foreground hover:opacity-90">
              {i === STEPS.length - 1 ? "Start over" : "Next"}
            </button>
          </div>
        </div>

        {/* numbered legend: the labels' text for phones and screen readers */}
        <ol className="mt-5 grid gap-2 text-sm text-muted-foreground sm:grid-cols-2 md:hidden">
          {step.markers.map((m, n) => (
            <li key={n} className="flex items-center gap-2.5">
              <span className="grid size-5 shrink-0 place-items-center rounded-full bg-[#7c3aed] font-mono text-[10px] font-semibold text-white">{n + 1}</span>
              {m.kind === "tap" && <Hand className="size-3.5 shrink-0" aria-label="Press" />}
              {m.label}
            </li>
          ))}
        </ol>
        <ul className="sr-only">
          {step.markers.map((m, n) => (
            <li key={n}>
              {n + 1}. {m.kind === "tap" ? "Press: " : ""}
              {m.label}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
