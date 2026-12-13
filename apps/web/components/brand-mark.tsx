/**
 * HireLens mark: a person seen through a lens. Calm graphite tile, one soft accent on the person,
 * so it reads as "people first" rather than flashy.
 */
export function BrandMark({ className = "size-7" }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} role="img" aria-label="HireLens">
      <defs>
        <linearGradient id="hl-mark-accent" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#a5b4fc" />
          <stop offset="1" stopColor="#7dd3fc" />
        </linearGradient>
        <clipPath id="hl-mark-lens">
          <circle cx="29" cy="29" r="15" />
        </clipPath>
      </defs>
      <rect x="1" y="1" width="62" height="62" rx="15" fill="#18181b" stroke="rgba(255,255,255,0.12)" strokeWidth="2" />
      <g clipPath="url(#hl-mark-lens)">
        <circle cx="29" cy="25" r="5.5" fill="url(#hl-mark-accent)" />
        <path d="M17.5 44c1.4-7 6-10.5 11.5-10.5S39.1 37 40.5 44" fill="url(#hl-mark-accent)" opacity="0.85" />
      </g>
      <circle cx="29" cy="29" r="15" fill="none" stroke="#e4e4e7" strokeWidth="3.5" />
      <path d="M40.5 40.5 L49 49" stroke="#e4e4e7" strokeWidth="5" strokeLinecap="round" />
    </svg>
  );
}
