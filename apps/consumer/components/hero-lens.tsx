"use client";

import { useEffect, useRef } from "react";

/**
 * The brand idea, large: two lenses (you and the job). They start slightly apart and glide together
 * as the page scrolls; the overlap ("the fit") lights up. Same geometry as the app's splash and logo.
 */
export function HeroLens() {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    const svg = ref.current;
    if (!svg) return;
    const q = (s: string) => svg.querySelectorAll<SVGCircleElement>(s);
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    const set = () => {
      raf = 0;
      const frozen = still || document.documentElement.dataset.motion === "still";
      const p = frozen ? 1 : Math.min(1, window.scrollY / (window.innerHeight * 0.5));
      const gap = 4 * (1 - p);
      q("[data-l]").forEach((c) => c.setAttribute("cx", String(25 - gap)));
      q("[data-r]").forEach((c) => c.setAttribute("cx", String(39 + gap)));
      svg.style.setProperty("--fit", String(0.55 + 0.45 * p));
    };
    const on = () => (raf ||= requestAnimationFrame(set));
    set();
    window.addEventListener("scroll", on, { passive: true });
    const mo = new MutationObserver(on);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-motion"] });
    return () => {
      window.removeEventListener("scroll", on);
      mo.disconnect();
      cancelAnimationFrame(raf);
    };
  }, []);
  return (
    <svg ref={ref} viewBox="0 0 64 40" className="h-auto w-full max-w-[220px] overflow-visible" aria-hidden="true">
      <defs>
        <clipPath id="hero-clip">
          <circle data-l cx="21" cy="20" r="14" />
        </clipPath>
        <linearGradient id="hero-fit" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.55" stopColor="#c4b5fd" />
          <stop offset="1" stopColor="#67e8f9" />
        </linearGradient>
        <filter id="hero-glow" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="2.6" />
        </filter>
      </defs>
      <g className="hl-lens hl-lens-fit" style={{ opacity: "var(--fit, 0.55)" }}>
        <circle data-r cx="43" cy="20" r="14" fill="url(#hero-fit)" clipPath="url(#hero-clip)" filter="url(#hero-glow)" opacity="0.8" />
        <circle data-r cx="43" cy="20" r="14" fill="url(#hero-fit)" clipPath="url(#hero-clip)" />
      </g>
      <g className="hl-lens hl-lens-l">
        <circle data-l cx="21" cy="20" r="14" fill="none" stroke="currentColor" strokeOpacity="0.55" strokeWidth="1.4" />
      </g>
      <g className="hl-lens hl-lens-r">
        <circle data-r cx="43" cy="20" r="14" fill="none" stroke="currentColor" strokeWidth="1.4" />
      </g>
    </svg>
  );
}
