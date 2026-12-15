"use client";

import { useEffect, useRef } from "react";

/**
 * The Hirelens AI wallpaper: four softly glowing atoms joined like a molecule, slowly turning in 3D
 * while their colours drift. Kept dim and behind everything; it never takes clicks, is hidden from
 * screen readers, pauses when the tab is hidden, and holds still for reduced-motion users.
 *
 * Shared by the user app and the consumer site. Defaults reproduce the app exactly.
 *  - tone: "dark" (app default), "light" (for light pages) or "auto" (reads <html data-theme>).
 *  - scrollTurn: adds a little extra turn as the page scrolls (landing page).
 *  - still: freeze the drawing (e.g. a "Focus" theme); reduced-motion always freezes it.
 *  - className: override the canvas placement (default: absolute, fills its parent).
 */
export type BackdropTone = "dark" | "light" | "auto";

const ATOMS: [number, number, number][] = [
  [0, 0, 0], // centre
  [0.95, 0.35, -0.3],
  [-0.6, 0.55, 0.75],
  [-0.35, -0.95, -0.45],
];
const BONDS: [number, number][] = [
  [0, 1],
  [0, 2],
  [0, 3],
  [1, 2],
];
const HUES = [265, 200, 320, 160]; // violet, sky, pink, teal: in step with the rim colours

const DEFAULT_CLASS = "pointer-events-none absolute inset-0 -z-10 h-full w-full opacity-70 blur-[1px]";

export function MoleculeBackdrop({
  tone = "dark",
  scrollTurn = false,
  still: stillProp = false,
  className = DEFAULT_CLASS,
}: {
  tone?: BackdropTone;
  scrollTurn?: boolean;
  still?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    const isStill = () => reduced || stillProp || (tone === "auto" && document.documentElement.dataset.motion === "still");
    const isLight = () => tone === "light" || (tone === "auto" && document.documentElement.dataset.tone === "light");
    let raf = 0;
    let w = 0;
    let h = 0;
    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    const draw = (t: number) => {
      ctx.clearRect(0, 0, w, h);
      const light = isLight();
      // On light pages the same hues are drawn deeper and a touch stronger so they still read.
      const L = light ? 55 : 70;
      const Lg = light ? 52 : 65;
      const Lc = light ? 60 : 75;
      const k = light ? 1.35 : 1;
      const s = t / 1000;
      const extra = scrollTurn ? window.scrollY * 0.0009 : 0;
      const ay = s * 0.08 + extra; // slow turn
      const ax = 0.45 + Math.sin(s * 0.07) * 0.25 + extra * 0.3; // gentle tilt
      const size = Math.min(w, h) * 0.3;
      const cx = w / 2;
      const cy = h / 2;
      const pts = ATOMS.map(([x, y, z], i) => {
        const x1 = x * Math.cos(ay) + z * Math.sin(ay);
        const z1 = -x * Math.sin(ay) + z * Math.cos(ay);
        const y1 = y * Math.cos(ax) - z1 * Math.sin(ax);
        const z2 = y * Math.sin(ax) + z1 * Math.cos(ax);
        const depth = 1 / (1 + z2 * 0.35); // perspective: nearer atoms are bigger and brighter
        return { x: cx + x1 * size * depth, y: cy + y1 * size * depth, z: z2, d: depth, hue: (HUES[i]! + s * 6) % 360 };
      });
      ctx.lineWidth = 1;
      for (const [a, b] of BONDS) {
        const p = pts[a]!;
        const q = pts[b]!;
        const g = ctx.createLinearGradient(p.x, p.y, q.x, q.y);
        g.addColorStop(0, `hsla(${p.hue}, 40%, ${L}%, ${0.16 * k})`);
        g.addColorStop(1, `hsla(${q.hue}, 40%, ${L}%, ${0.16 * k})`);
        ctx.strokeStyle = g;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(q.x, q.y);
        ctx.stroke();
      }
      for (const p of [...pts].sort((a, b) => b.z - a.z)) {
        const r = (p.x === cx && p.y === cy ? 18 : 13) * p.d + 6;
        const glow = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 3.2);
        glow.addColorStop(0, `hsla(${p.hue}, 45%, ${Lg}%, ${0.16 * p.d * k})`);
        glow.addColorStop(1, `hsla(${p.hue}, 45%, ${Lg}%, 0)`);
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r * 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = `hsla(${p.hue}, 35%, ${Lc}%, ${0.22 * p.d * k})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    let frozenAt = 0;
    const loop = (t: number) => {
      if (isStill()) {
        if (!frozenAt) frozenAt = t;
        draw(frozenAt);
      } else {
        frozenAt = 0;
        draw(t);
      }
      raf = requestAnimationFrame(loop);
    };
    const onVisibility = () => {
      cancelAnimationFrame(raf);
      if (!document.hidden && !reduced) raf = requestAnimationFrame(loop);
    };
    if (reduced) draw(0);
    else raf = requestAnimationFrame(loop);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [tone, scrollTurn, stillProp]);

  return <canvas ref={ref} aria-hidden="true" className={className} />;
}
