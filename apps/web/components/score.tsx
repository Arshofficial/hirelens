import { cn } from "@/lib/utils";

export function scoreTone(score: number) {
  return score >= 75 ? "text-success" : score >= 50 ? "text-warning" : "text-destructive";
}

export function ScoreRing({ score, size = 96 }: { score: number; size?: number }) {
  const r = 42;
  const c = 2 * Math.PI * r;
  return (
    <figure className="relative inline-flex" style={{ width: size, height: size }} aria-label={`Match score ${score} out of 100`}>
      <svg viewBox="0 0 100 100" className="-rotate-90" width={size} height={size} aria-hidden="true">
        <circle cx="50" cy="50" r={r} fill="none" stroke="var(--muted)" strokeWidth="10" />
        <circle
          cx="50"
          cy="50"
          r={r}
          fill="none"
          stroke="currentColor"
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - score / 100)}
          className={scoreTone(score)}
        />
      </svg>
      <span className={cn("absolute inset-0 flex items-center justify-center text-2xl font-bold", scoreTone(score))}>{score}</span>
    </figure>
  );
}
