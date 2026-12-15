"use client";

import { useState } from "react";
import { Loader2, ShieldCheck, ShieldX } from "lucide-react";
import type { CitedChunk, MatchReportDto, Requirement, TailorResultDto } from "@hirelens/shared";
import { Citation } from "@/components/citation";
import { ScoreRing } from "@/components/score";
import { EmptyState, ErrorState, LoadingState } from "@/components/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError, api } from "@/lib/api";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import { fmtDate } from "@/lib/utils";

export function ReportView({ id, onOpenTracker }: { id: string; onOpenTracker: () => void }) {
  const { data, error, loading, reload } = useApi<{ report: MatchReportDto }>(id ? `/v1/matches/${id}` : null);
  if (loading && !data) return <LoadingState label="Loading report…" rows={5} />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;
  const r = data.report;
  const chunkById = new Map(r.chunks.map((c) => [c.chunkId, c]));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-6">
        <ScoreRing score={r.score} />
        <div className="min-w-0 flex-1">
          <h2 className="text-2xl font-bold tracking-tight">{r.jdTitle}</h2>
          <p className="text-muted-foreground">
            {r.resumeTitle} · {fmtDate(r.createdAt)} · <span className="font-mono text-xs">{r.model}</span>
          </p>
          <p className="mt-2 max-w-3xl">{r.report.summary}</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {r.citations.valid}/{r.citations.total} evidence quotes verified against your resume; unverifiable quotes were removed.
          </p>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Requirements title="Must-have" items={r.report.mustHave} chunks={chunkById} />
        <Requirements title="Nice-to-have" items={r.report.niceToHave} chunks={chunkById} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Skill gaps</CardTitle>
          <CardDescription>
            Skills this job asks for that your resume doesn&apos;t show. If you have them, add them to your resume (recruiter filters and ATS search
            for these words); if not, they&apos;re what to learn for roles like this.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          {skillGaps(r.report.missingKeywords).length ? (
            skillGaps(r.report.missingKeywords).map((k) => (
              <Badge key={k} variant="outline">
                {k}
              </Badge>
            ))
          ) : (
            <p className="text-sm text-muted-foreground">None — nice.</p>
          )}
        </CardContent>
      </Card>

      <Tailor reportId={r.id} />
      <AddToTracker reportId={r.id} jdTitle={r.jdTitle} onOpenTracker={onOpenTracker} />
    </div>
  );
}

const STATUS: Record<Requirement["status"], { label: string; variant: "success" | "warning" | "destructive" }> = {
  met: { label: "Met", variant: "success" },
  partial: { label: "Partial", variant: "warning" },
  missing: { label: "Missing", variant: "destructive" },
};

function Requirements({ title, items, chunks }: { title: string; items: Requirement[]; chunks: Map<string, CitedChunk> }) {
  const met = items.filter((i) => i.status === "met").length;
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{items.length ? `${met} of ${items.length} met` : "None listed in the job description"}</CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="space-y-3">
          {items.map((req, i) => (
            <li key={i} className="space-y-1">
              <div className="flex items-start gap-2">
                <Badge variant={STATUS[req.status].variant} className="mt-0.5 shrink-0">
                  {STATUS[req.status].label}
                </Badge>
                <span>{req.requirement}</span>
              </div>
              {req.evidence.map((e, j) => (
                <blockquote key={j} className="ml-16 border-l-2 pl-3 text-sm text-muted-foreground">
                  “{e.quote}” <Citation label={`R${(chunks.get(e.chunkId)?.ord ?? 0) + 1}`} chunk={chunks.get(e.chunkId)} quote={e.quote} />
                </blockquote>
              ))}
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

function Tailor({ reportId }: { reportId: string }) {
  const { auth } = useSession();
  const [state, setState] = useState<{ busy: boolean; result?: TailorResultDto; error?: ApiError }>({ busy: false });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Bullets rewritten by Hirelens AI</CardTitle>
        <CardDescription>
          Your existing experience rewritten in this job&apos;s language, ready to paste into your resume before you apply. Built only from facts in
          your resume, each with its source, so nothing is invented.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <Button
          onClick={() => {
            setState({ busy: true });
            api<{ tailoring: TailorResultDto }>(auth, `/v1/matches/${reportId}/tailor`, { method: "POST" })
              .then((r) => setState({ busy: false, result: r.tailoring }))
              .catch((e: ApiError) => setState({ busy: false, error: e }));
          }}
          disabled={state.busy}
        >
          {state.busy ? (
            <>
              <Loader2 className="animate-spin" aria-hidden="true" /> Generating…
            </>
          ) : state.result ? (
            "Regenerate"
          ) : (
            "Suggest bullets"
          )}
        </Button>
        {state.error && <ErrorState error={state.error} />}
        {state.result && (
          <div aria-live="polite" className="space-y-4">
            {state.result.bullets.length ? (
              <ul className="space-y-2">
                {state.result.bullets.map((b, i) => (
                  <li key={i} className="flex gap-2">
                    <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" aria-label="Grounded" />
                    <div>
                      <p>
                        {b.text} <Citation label={`R${b.chunk.ord + 1}`} chunk={b.chunk} quote={b.sourceQuote} />
                      </p>
                      <p className="text-xs text-muted-foreground">Targets: {b.targetsRequirement}</p>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState title="No grounded bullets" body="Your resume doesn't contain evidence for this job's requirements, so nothing was suggested." />
            )}
            {state.result.refused.length > 0 && (
              <details className="rounded-md border p-3">
                <summary className="cursor-pointer text-sm font-medium">
                  {state.result.refused.length} suggestion(s) refused — no source in your resume
                </summary>
                <ul className="mt-2 space-y-2">
                  {state.result.refused.map((r, i) => (
                    <li key={i} className="flex gap-2 text-sm">
                      <ShieldX className="mt-0.5 size-4 shrink-0 text-destructive" aria-label="Refused" />
                      <span>
                        <s className="text-muted-foreground">{r.text}</s> — {r.reason}
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function AddToTracker({ reportId, jdTitle, onOpenTracker }: { reportId: string; jdTitle: string; onOpenTracker: () => void }) {
  const { auth } = useSession();
  // Titles of JDs created from pooled postings look like "Role · Company".
  const split = jdTitle.lastIndexOf(" · ");
  const [company, setCompany] = useState(split > 0 ? jdTitle.slice(split + 3, split + 123) : "");
  const [role, setRole] = useState((split > 0 ? jdTitle.slice(0, split) : jdTitle).slice(0, 120));
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const [error, setError] = useState<ApiError | null>(null);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Track this application</CardTitle>
      </CardHeader>
      <CardContent>
        {state === "done" ? (
          <p className="text-success" role="status">
            Added.{" "}
<button className="underline" onClick={onOpenTracker}>
              Open tracker
            </button>
          </p>
        ) : (
          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              setState("busy");
              api(auth, "/v1/applications", { body: { reportId, company, role } })
                .then(() => setState("done"))
                .catch((err: ApiError) => {
                  setError(err);
                  setState("idle");
                });
            }}
          >
            <div className="space-y-1.5">
              <Label htmlFor="company">Company</Label>
              <Input id="company" required maxLength={120} value={company} onChange={(e) => setCompany(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="role">Role</Label>
              <Input id="role" required maxLength={120} value={role} onChange={(e) => setRole(e.target.value)} />
            </div>
            <Button type="submit" disabled={state === "busy"}>
              Add to tracker
            </Button>
            {error && <ErrorState error={error} />}
          </form>
        )}
      </CardContent>
    </Card>
  );
}

/** Older reports listed places, hours and language levels as "keywords": keep only learnable skills. */
const NOT_A_SKILL =
  /\b(hours?|time ?zones?|overlap|[A-Z]{2,3}T|UTC|GMT|EU|EMEA|APAC|LATAM|US|USA|UK|remote|on-?site|hybrid|relocat\w*|visa|english|german|french|spanish|portuguese|[ABC][12]|fluent|native|junior|senior|mid-?level|years?)\b/i;
const COUNTRY = /^(turkey|brazil|india|germany|france|spain|portugal|poland|canada|mexico|argentina|netherlands|italy|ireland|europe|asia|africa|americas?)$/i;
function skillGaps(keywords: string[]): string[] {
  return keywords.filter((k) => !NOT_A_SKILL.test(k) && !COUNTRY.test(k.trim()));
}
