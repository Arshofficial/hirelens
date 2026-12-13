"use client";

import { useState } from "react";
import { ExternalLink, Wand2 } from "lucide-react";
import { ApplicationStatus, type ApplicationDto } from "@hirelens/shared";
import { scoreTone } from "@/components/score";
import { EmptyState, ErrorState, LoadingState } from "@/components/states";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ApiError, api } from "@/lib/api";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import { cn, fmtDate } from "@/lib/utils";

export function TrackerView({
  onOpenReport,
  onFindJobs,
  onOpenApplyAi,
}: {
  onOpenReport: (id: string) => void;
  onFindJobs: () => void;
  onOpenApplyAi?: (a: ApplicationDto) => void;
}) {
  const { auth } = useSession();
  const { data, error, loading, reload, setData } = useApi<{ applications: ApplicationDto[] }>("/v1/applications");
  const [saveError, setSaveError] = useState<ApiError | null>(null);

  async function updateStatus(app: ApplicationDto, status: ApplicationDto["status"]) {
    setSaveError(null);
    const prev = data;
    setData((d) => d && { applications: d.applications.map((a) => (a.id === app.id ? { ...a, status } : a)) });
    try {
      await api(auth, `/v1/applications/${app.id}`, { method: "PATCH", body: { status }, queue: true });
    } catch (e) {
      setData(prev);
      setSaveError(e as ApiError);
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-2xl font-bold tracking-tight">Application tracker</h2>
        <p className="text-muted-foreground">Jobs you&apos;ve analysed or applied to, with match scores and status.</p>
      </div>
      {saveError && <ErrorState error={saveError} />}
      <Card>
        <CardContent className="pt-5">
          {loading && !data ? (
            <LoadingState label="Loading applications…" />
          ) : error ? (
            <ErrorState error={error} onRetry={reload} />
          ) : !data?.applications.length ? (
            <EmptyState
              title="Nothing tracked yet"
              body="Open a job and choose “Apply with AI”, or run a match and choose “Add to tracker”."
              action={
                <button className="text-sm underline underline-offset-2" onClick={onFindJobs}>
                  Browse the job pool
                </button>
              }
            />
          ) : (
            <Table>
              <TableCaption>{data.applications.length} application(s)</TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead>Company</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Score</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead><span className="sr-only">Actions</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.applications.map((a) => (
                  <TableRow key={a.id}>
                    <TableCell className="font-medium">{a.company}</TableCell>
                    <TableCell>
                      <div>{a.role}</div>
                      {a.via === "ai" && (
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                          <span className="inline-flex items-center gap-1">
                            <Wand2 className="size-3" aria-hidden="true" />{" "}
                            {a.status === "preparing" ? `Waiting for ${a.provider === "openai" ? "ChatGPT" : "Claude"}` : a.provider ? `Applied with ${a.provider === "openai" ? "ChatGPT" : "Claude"}` : "Applied with AI help"}
                          </span>
                          {a.jobUrl && (
                            <a className="inline-flex items-center gap-0.5 underline underline-offset-2" href={a.jobUrl} target="_blank" rel="noopener noreferrer">
                              Apply link <ExternalLink className="size-3" aria-hidden="true" />
                            </a>
                          )}
                        </div>
                      )}
                    </TableCell>
                    <TableCell>
                      <span className={cn("font-semibold", a.score !== null && scoreTone(a.score))}>{a.score ?? "—"}</span>
                      {a.tailoredScore !== null && (
                        <span title="HireLens score for the tailored resume">
                          {" "}
                          → <span className={cn("font-semibold", scoreTone(a.tailoredScore))}>{a.tailoredScore}</span>
                        </span>
                      )}
                      {a.rescoring && <span className="text-xs text-muted-foreground"> · scoring…</span>}
                    </TableCell>
                    <TableCell>
                      {a.status === "preparing" ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-violet-500/15 px-2 py-0.5 text-xs text-violet-200">
                          <Wand2 className="size-3" aria-hidden="true" /> In {a.provider === "openai" ? "ChatGPT" : "Claude"} queue
                        </span>
                      ) : (
                      <select
                        aria-label={`Status for ${a.company} – ${a.role}`}
                        className="h-8 rounded-md border bg-background px-2 text-sm capitalize disabled:opacity-70"
                        value={a.status}
                        
                        onChange={(e) => updateStatus(a, e.target.value as ApplicationDto["status"])}
                      >
                        {ApplicationStatus.options.filter((s) => s !== "preparing").map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                      )}
                    </TableCell>
                    <TableCell className="text-muted-foreground">{fmtDate(a.appliedAt ?? a.createdAt)}</TableCell>
                    <TableCell className="space-x-3 whitespace-nowrap">
                      {a.via === "ai" && a.postingId && onOpenApplyAi && (
                        <button className="text-sm underline underline-offset-2" onClick={() => onOpenApplyAi(a)}>
                          {a.hasKit ? "Application kit" : a.tailoredScore === null ? "Check tailored resume" : "Details"}
                          <span className="sr-only"> for {a.company}</span>
                        </button>
                      )}
                      {a.reportId && (
                        <button className="text-sm underline underline-offset-2" onClick={() => onOpenReport(a.reportId!)}>
                          View report<span className="sr-only"> for {a.company}</span>
                        </button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
