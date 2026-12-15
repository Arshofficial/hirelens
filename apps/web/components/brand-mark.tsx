import { useId } from "react";

/**
 * Hirelens AI mark: two lenses overlapping, you and the job; the bright overlap is the fit.
 * Monochrome on a graphite tile, so it sits quietly next to the wordmark.
 */
export function BrandMark({ className = "size-7" }: { className?: string }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`hl-tile-${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#2a2a2e" />
          <stop offset="1" stopColor="#0c0c0e" />
        </linearGradient>
        <linearGradient id={`hl-fit-${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#c7d2fe" />
        </linearGradient>
        <clipPath id={`hl-left-${id}`}>
          <circle cx="12.75" cy="16" r="6.75" />
        </clipPath>
      </defs>
      <rect x="0.5" y="0.5" width="31" height="31" rx="8.5" fill={`url(#hl-tile-${id})`} stroke="rgba(255,255,255,0.10)" />
      <circle cx="19.25" cy="16" r="6.75" fill={`url(#hl-fit-${id})`} clipPath={`url(#hl-left-${id})`} />
      <circle cx="12.75" cy="16" r="6.75" fill="none" stroke="rgba(255,255,255,0.55)" strokeWidth="1.4" />
      <circle cx="19.25" cy="16" r="6.75" fill="none" stroke="rgba(255,255,255,0.9)" strokeWidth="1.4" />
    </svg>
  );
}
