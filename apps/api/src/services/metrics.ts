import type { MetricsDto } from "@hirelens/shared";
import type { Queryable } from "../db/index.js";

const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));

/** Aggregates from llm_calls / jobs / match_reports / eval_runs. userId=null → global (admin). */
export async function getMetrics(q: Queryable, userId: string | null, days: number): Promise<MetricsDto> {
  const scopeSql = "($1::uuid is null or user_id = $1::uuid)";
  const since = "now() - make_interval(days => $2)";

  const [t] = await q.query(
    `select count(*)::int as calls,
            coalesce(sum(input_tokens), 0)::bigint as input_tokens,
            coalesce(sum(output_tokens), 0)::bigint as output_tokens,
            coalesce(sum(cost_usd), 0)::float8 as cost_usd,
            avg(case when cache_hit then 1.0 else 0.0 end) filter (where purpose in ('match','tailor','embed'))::float8 as cache_hit_rate,
            percentile_cont(0.5) within group (order by latency_ms) filter (where not cache_hit and ok and purpose <> 'embed') as p50,
            percentile_cont(0.95) within group (order by latency_ms) filter (where not cache_hit and ok and purpose <> 'embed') as p95,
            count(*) filter (where not ok)::int as failed_calls
       from public.llm_calls where ${scopeSql} and created_at > ${since}`,
    [userId, days],
  );
  const [j] = await q.query(
    `select count(*) filter (where status = 'failed')::int as failed, count(*) filter (where status = 'dead')::int as dead
       from public.jobs where ${scopeSql} and created_at > ${since}`,
    [userId, days],
  );
  const [a] = await q.query(
    `select count(*)::int as analyses from public.match_reports where ${scopeSql} and created_at > ${since}`,
    [userId, days],
  );
  const daily = await q.query(
    `select to_char(date_trunc('day', created_at), 'YYYY-MM-DD') as day, count(*)::int as calls,
            coalesce(sum(input_tokens + output_tokens), 0)::bigint as tokens,
            coalesce(sum(cost_usd), 0)::float8 as cost_usd,
            percentile_cont(0.95) within group (order by latency_ms) filter (where not cache_hit and ok and purpose <> 'embed') as p95
       from public.llm_calls where ${scopeSql} and created_at > ${since}
      group by 1 order by 1`,
    [userId, days],
  );
  const evals = await q.query(
    `select created_at, model, n_cases, score_agreement, citation_validity, hallucinated_bullet_rate, passed
       from public.eval_runs order by created_at desc limit 30`,
  );

  const analyses = Number(a?.analyses ?? 0);
  const cost = Number(t?.cost_usd ?? 0);
  return {
    scope: userId ? "me" : "global",
    days,
    totals: {
      calls: Number(t?.calls ?? 0),
      inputTokens: Number(t?.input_tokens ?? 0),
      outputTokens: Number(t?.output_tokens ?? 0),
      costUsd: cost,
      cacheHitRate: n(t?.cache_hit_rate),
      p50LatencyMs: n(t?.p50),
      p95LatencyMs: n(t?.p95),
      failedCalls: Number(t?.failed_calls ?? 0),
      failedJobs: Number(j?.failed ?? 0),
      deadJobs: Number(j?.dead ?? 0),
      analyses,
      costPerAnalysisUsd: analyses ? cost / analyses : null,
    },
    daily: daily.map((d) => ({ day: String(d.day), calls: Number(d.calls), tokens: Number(d.tokens), costUsd: Number(d.cost_usd), p95LatencyMs: n(d.p95) })),
    evals: evals.reverse().map((e) => ({
      createdAt: new Date(e.created_at as string).toISOString(),
      model: String(e.model),
      nCases: Number(e.n_cases),
      scoreAgreement: n(e.score_agreement),
      citationValidity: n(e.citation_validity),
      hallucinatedBulletRate: n(e.hallucinated_bullet_rate),
      passed: Boolean(e.passed),
    })),
  };
}
