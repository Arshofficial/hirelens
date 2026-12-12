import type { EligibilityDto } from "@hirelens/shared";

/** Amber pill for jobs the user can't take from their country without relocating; grey when the region isn't stated. */
export function EligibilityPill({ e, home }: { e?: EligibilityDto; home?: string | null }) {
  if (!e) return null;
  if (!e.eligible)
    return (
      <span
        className="rounded-full border border-amber-400/30 bg-amber-400/10 px-2 py-0.5 text-[11px] text-amber-200"
        title="You'd need to relocate or already have the right to work there"
      >
        {e.label} · outside {home ?? "your region"}
      </span>
    );
  if (e.status === "unknown" && e.label) return <span className="rounded-full bg-white/5 px-2 py-0.5 text-[11px] text-zinc-400">{e.label}</span>;
  return null;
}
