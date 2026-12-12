import { AlertTriangle, Inbox, Loader2, RotateCw } from "lucide-react";
import type { ApiError } from "@/lib/api";
import { Skeleton } from "./ui/skeleton";

export function LoadingState({ label = "Loading…", rows = 3 }: { label?: string; rows?: number }) {
  return (
    <div role="status" aria-live="polite" className="space-y-3">
      <span className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" aria-hidden="true" /> {label}
      </span>
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-10 w-full" />
      ))}
    </div>
  );
}

export function EmptyState({ title, body, action }: { title: string; body: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed p-8 text-center">
      <Inbox className="size-8 text-muted-foreground" aria-hidden="true" />
      <h3 className="font-medium">{title}</h3>
      <p className="max-w-md text-sm text-muted-foreground">{body}</p>
      {action}
    </div>
  );
}

type Attempt = { provider: string; model: string; reason: string };

const PROVIDER: Record<string, string> = { gemini: "Gemini", groq: "Groq", openrouter: "OpenRouter", openai: "OpenAI", mock: "Offline model" };

/** Turn API / job errors into one calm sentence a user can act on. */
export function friendlyError(error: ApiError | Error): { title: string; hint?: string; attempts?: Attempt[] } {
  const code = "code" in error ? error.code : undefined;
  const details = "details" in error ? (error.details as { attempts?: Attempt[]; retryAfterSeconds?: number } | undefined) : undefined;
  const msg = error.message ?? "";
  if (msg === "AI_UNAVAILABLE" || /All AI providers failed|LLM provider rejected/i.test(msg)) {
    const attempts =
      details?.attempts ??
      [...msg.matchAll(/(\w+)\/([\w.:/-]+) \(([^)]+)\)/g)].map((m) => ({ provider: m[1]!, model: m[2]!, reason: m[3]! }));
    const keyProblem = attempts.some((a) => /key/i.test(a.reason));
    return {
      title: "The AI service couldn't take this request right now.",
      hint: keyProblem ? "An AI provider key looks invalid. Check your API key settings." : "We tried the backup models too. Try again in a minute.",
      attempts,
    };
  }
  if (code === "RATE_LIMITED") return { title: "You're going a bit fast.", hint: `Try again in ${details?.retryAfterSeconds ?? 30}s.` };
  if (code === "BUDGET_EXCEEDED") return { title: "You've used today's AI allowance.", hint: "It resets at 05:30 IST (00:00 UTC)." };
  if (code === "NETWORK") return { title: "Can't reach the server.", hint: "Check your connection — the API may be waking up." };
  if (/quota|429|per day limit|RESOURCE_EXHAUSTED/i.test(msg))
    return { title: "Today's free AI limit is used up.", hint: "It resets at 05:30 IST (00:00 UTC). Job search and filters still work meanwhile." };
  if (/could not be processed|couldn't prepare this job posting/i.test(msg))
    return { title: "We couldn't prepare this job posting.", hint: "The AI service was busy. Try again — it usually works on the next go." };
  if (/couldn't be read/i.test(msg)) return { title: "Your resume couldn't be read.", hint: "Upload it again from Documents (PDF or DOCX with selectable text)." };
  if (/timed out/i.test(msg)) return { title: "That took too long.", hint: "Try again — it's usually quicker the second time." };
  return { title: msg || "Something went wrong." };
}

export function ErrorState({ error, onRetry }: { error: ApiError | Error; onRetry?: () => void }) {
  const requestId = "requestId" in error ? error.requestId : undefined;
  const f = friendlyError(error);
  return (
    <div role="alert" className="flex items-start gap-3 rounded-lg border border-amber-400/25 bg-amber-400/[0.06] px-3 py-2.5 text-sm">
      <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-300" aria-hidden="true" />
      <div className="min-w-0 flex-1 space-y-1">
        <p className="text-zinc-100">{f.title}</p>
        {f.hint && <p className="text-zinc-400">{f.hint}</p>}
        {(f.attempts?.length || requestId) && (
          <details className="text-xs text-zinc-500">
            <summary className="cursor-pointer select-none hover:text-zinc-300">Details</summary>
            <ul className="mt-1 space-y-0.5">
              {f.attempts?.map((a, i) => (
                <li key={i}>
                  {PROVIDER[a.provider] ?? a.provider} <span className="font-mono">{a.model}</span>: {a.reason}
                </li>
              ))}
              {requestId && (
                <li>
                  Request ID: <code>{requestId}</code>
                </li>
              )}
            </ul>
          </details>
        )}
      </div>
      {onRetry && (
        <button onClick={onRetry} className="flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs text-zinc-200 hover:bg-white/10">
          <RotateCw className="size-3.5" aria-hidden="true" /> Retry
        </button>
      )}
    </div>
  );
}
