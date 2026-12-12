"use client";

import { useState } from "react";
import type { MeDto, MetricsDto } from "@hirelens/shared";
import { AppShell } from "@/components/app-shell";
import { RequireSession } from "@/components/require-session";
import { EmptyState, ErrorState, LoadingState } from "@/components/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useApi } from "@/lib/use-api";
import { fmtDate, fmtMs, fmtPct, fmtUsd } from "@/lib/utils";

export default function AdminPage() {
  return (
    <AppShell>
      <RequireSession>
        <Metrics />
      </RequireSession>
    </AppShell>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardDescription>{label}</CardDescription>
        <CardTitle className="text-2xl">{value}</CardTitle>
      </CardHeader>
      {hint && <CardContent className="text-xs text-muted-foreground">{hint}</CardContent>}
    </Card>
  );
}

function Metrics() {
  const me = useApi<MeDto>("/v1/me");
  const [days, setDays] = useState(14);
  const [scope, setScope] = useState<"me" | "global">("me");
  const { data, error, loading, reload } = useApi<{ metrics: MetricsDto }>(`/v1/metrics?days=${days}&scope=${scope}`);
  const m = data?.metrics;
  const maxTokens = Math.max(1, ...(m?.daily.map((d) => d.tokens) ?? [1]));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">LLM ops metrics</h1>
          <p className="text-muted-foreground">Measured from the llm_calls, jobs and eval_runs tables — nothing here is estimated by hand.</p>
        </div>
        <div className="flex items-center gap-2">
          <label htmlFor="days" className="text-sm">
            Range
          </label>
          <select id="days" className="h-9 rounded-md border bg-background px-2 text-sm" value={days} onChange={(e) => setDays(Number(e.target.value))}>
            {[1, 7, 14, 30, 90].map((d) => (
              <option key={d} value={d}>
                Last {d} day{d > 1 ? "s" : ""}
              </option>
            ))}
          </select>
          {me.data?.isAdmin && (
            <Button variant="outline" size="sm" onClick={() => setScope((s) => (s === "me" ? "global" : "me"))} aria-pressed={scope === "global"}>
              {scope === "me" ? "Show all users" : "Show only me"}
            </Button>
          )}
        </div>
      </div>

      {me.data && (
        <p className="text-sm text-muted-foreground">
          Daily token budget: {me.data.budget.usedToday.toLocaleString()} / {me.data.budget.dailyTokens.toLocaleString()} used today (resets 00:00 UTC).
        </p>
      )}

      {loading && !m ? (
        <LoadingState label="Loading metrics…" rows={4} />
      ) : error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !m || m.totals.calls === 0 ? (
        <EmptyState title="No LLM calls in this range" body="Run a match or ask a chat question and the numbers will show up here." />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="LLM calls" value={m.totals.calls.toLocaleString()} hint={`${m.totals.failedCalls} failed`} />
            <Stat label="Tokens (in / out)" value={`${(m.totals.inputTokens / 1000).toFixed(1)}k / ${(m.totals.outputTokens / 1000).toFixed(1)}k`} />
            <Stat label="Estimated cost" value={fmtUsd(m.totals.costUsd)} hint="At paid-tier list prices; free tier bills $0" />
            <Stat label="Cost per analysis" value={m.totals.costPerAnalysisUsd === null ? "—" : fmtUsd(m.totals.costPerAnalysisUsd)} hint={`${m.totals.analyses} match report(s)`} />
            <Stat label="Latency p50" value={fmtMs(m.totals.p50LatencyMs)} hint="Generation calls, cache misses" />
            <Stat label="Latency p95" value={fmtMs(m.totals.p95LatencyMs)} />
            <Stat label="Cache hit rate" value={fmtPct(m.totals.cacheHitRate)} hint="Match, tailor and embedding calls" />
            <Stat label="Failed / dead jobs" value={`${m.totals.failedJobs} / ${m.totals.deadJobs}`} hint="Dead = exhausted retries" />
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Daily usage</CardTitle>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Day</TableHead>
                    <TableHead>Calls</TableHead>
                    <TableHead className="w-1/3">Tokens</TableHead>
                    <TableHead>Cost</TableHead>
                    <TableHead>p95</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {m.daily.map((d) => (
                    <TableRow key={d.day}>
                      <TableCell>{d.day}</TableCell>
                      <TableCell>{d.calls}</TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <div className="h-2 rounded bg-primary" style={{ width: `${(d.tokens / maxTokens) * 100}%`, minWidth: 2 }} aria-hidden="true" />
                          <span className="text-xs text-muted-foreground">{d.tokens.toLocaleString()}</span>
                        </div>
                      </TableCell>
                      <TableCell>{fmtUsd(d.costUsd)}</TableCell>
                      <TableCell>{fmtMs(d.p95LatencyMs)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Eval runs</CardTitle>
          <CardDescription>20 labelled Test resume/JD pairs, run in CI against the real model.</CardDescription>
        </CardHeader>
        <CardContent>
          {!m?.evals.length ? (
            <EmptyState title="No eval runs stored yet" body="CI stores a run here when the GEMINI_API_KEY and EVAL_DATABASE_URL secrets are set." />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Model</TableHead>
                  <TableHead>Score agreement</TableHead>
                  <TableHead>Citation validity</TableHead>
                  <TableHead>Hallucinated bullets</TableHead>
                  <TableHead>Result</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {[...m.evals].reverse().map((e) => (
                  <TableRow key={e.createdAt}>
                    <TableCell>{fmtDate(e.createdAt)}</TableCell>
                    <TableCell className="font-mono text-xs">{e.model}</TableCell>
                    <TableCell>{fmtPct(e.scoreAgreement)}</TableCell>
                    <TableCell>{fmtPct(e.citationValidity)}</TableCell>
                    <TableCell>{fmtPct(e.hallucinatedBulletRate)}</TableCell>
                    <TableCell>
                      <Badge variant={e.passed ? "success" : "destructive"}>{e.passed ? "Pass" : "Fail"}</Badge>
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
