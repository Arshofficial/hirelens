"use client";

import { useState } from "react";
import Link from "next/link";
import { ApplicationStatus, type ApplicationDto } from "@hirelens/shared";
import { scoreTone } from "@/components/score";
import { EmptyState, ErrorState, LoadingState } from "@/components/states";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ApiError, api } from "@/lib/api";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import { cn, fmtDate } from "@/lib/utils";

export function TrackerView({ onOpenReport }: { onOpenReport?: (id: string) => void }) {
  const { auth } = useSession();
  const { data, error, loading, reload, setData } = useApi<{ applications: ApplicationDto[] }>("/v1/applications");
  const [saveError, setSaveError] = useState<ApiError | null>(null);

  async function updateStatus(app: ApplicationDto, status: ApplicationDto["status"]) {
    setSaveError(null);
    const prev = data;
    setData((d) => d && { applications: d.applications.map((a) => (a.id === app.id ? { ...a, status } : a)) });
    try {
      await api(auth, `/v1/applications/${app.id}`, { method: "PATCH", body: { status } });
    } catch (e) {
      setData(prev);
      setSaveError(e as ApiError);
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-2xl font-bold tracking-tight">Application tracker</h2>
        <p className="text-muted-foreground">Every job you&apos;ve analysed, with its match score and status.</p>
      </div>
      {saveError && <ErrorState error={saveError} />}
      <Card>
        <CardContent className="pt-5">
          {loading && !data ? (
            <LoadingState label="Loading applications…" />
          ) : error ? (
            <ErrorState error={error} onRetry={reload} />
          ) : !data?.applications.length ? (
            <EmptyState title="Nothing tracked yet" body="Open a match report and choose “Add to tracker”." action={<Link className="underline" href="/dashboard/">Go to documents</Link>} />
          ) : (
            <Table>
              <TableCaption>{data.applications.length} application(s)</TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead>Company</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Score</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Analysed</TableHead>
                  <TableHead><span className="sr-only">Report</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.applications.map((a) => (
                  <TableRow key={a.id}>
                    <TableCell className="font-medium">{a.company}</TableCell>
                    <TableCell>{a.role}</TableCell>
                    <TableCell className={cn("font-semibold", a.score !== null && scoreTone(a.score))}>{a.score ?? "—"}</TableCell>
                    <TableCell>
                      <select
                        aria-label={`Status for ${a.company} – ${a.role}`}
                        className="h-8 rounded-md border bg-background px-2 text-sm capitalize disabled:opacity-70"
                        value={a.status}
                        disabled={auth.demo}
                        onChange={(e) => updateStatus(a, e.target.value as ApplicationDto["status"])}
                      >
                        {ApplicationStatus.options.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </TableCell>
                    <TableCell className="text-muted-foreground">{fmtDate(a.createdAt)}</TableCell>
                    <TableCell>
                      {a.reportId && onOpenReport ? (
                        <button className="text-sm underline underline-offset-2" onClick={() => onOpenReport(a.reportId!)}>
                          View report<span className="sr-only"> for {a.company}</span>
                        </button>
                      ) : a.reportId && (
                        <Link className="text-sm underline underline-offset-2" href={`/report/?id=${a.reportId}`}>
                          View report<span className="sr-only"> for {a.company}</span>
                        </Link>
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
