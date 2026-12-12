import { MatchReport, TailorOutput, type CitedChunk, type MatchReportDto, type TailorResultDto } from "@hirelens/shared";
import type { Deps } from "../deps.js";
import type { Queryable } from "../db/index.js";
import { AppError, NotReadyError } from "../lib/errors.js";
import type { MatchHint, TailorHint } from "../llm/mock.js";
import type { CallCtx } from "../llm/service.js";
import { checkBullet, validateCitations, type ChunkRef } from "./grounding.js";
import {
  MATCH_JSON_SCHEMA,
  MATCH_PROMPT_VERSION,
  MATCH_SYSTEM,
  TAILOR_JSON_SCHEMA,
  TAILOR_PROMPT_VERSION,
  TAILOR_SYSTEM,
  matchPrompt,
  tailorPrompt,
} from "./prompts.js";

const MAX_RESUME_CHUNKS = 24;
const MAX_JD_CHUNKS = 20;

type DocMeta = { id: string; title: string; kind: string; status: string };

async function loadDoc(q: Queryable, userId: string, id: string, kind: "resume" | "jd"): Promise<DocMeta> {
  const [d] = await q.query<DocMeta>("select id, title, kind, status from public.documents where id = $1 and user_id = $2", [id, userId]);
  if (!d || d.kind !== kind) throw new AppError("NOT_FOUND", `${kind === "jd" ? "Job description" : "Resume"} not found`);
  // Still ingesting (e.g. a JD just created from a pooled posting): retry with backoff.
  if (d.status === "pending") throw new NotReadyError(`${d.title} is still processing`);
  if (d.status !== "ready")
    throw new AppError("CONFLICT", kind === "jd" ? "We couldn't prepare this job posting. Try again in a minute." : "Your resume couldn't be read. Upload it again from Documents.");
  return d;
}

/** Load chunks with stable labels (R1.., J1..). For long resumes, keep the chunks closest to the JD (RAG). */
export async function loadChunks(q: Queryable, docId: string, prefix: "R" | "J", limit: number, nearDocId?: string): Promise<ChunkRef[]> {
  const count = Number((await q.query<{ n: number }>("select count(*)::int as n from public.chunks where document_id = $1", [docId]))[0]?.n ?? 0);
  let rows: { id: string; ord: number; content: string; document_id: string }[];
  if (count > limit && nearDocId) {
    rows = await q.query(
      `with centroid as (select avg(embedding) as e from public.chunks where document_id = $2)
       select c.id, c.ord, c.content, c.document_id from public.chunks c, centroid
        where c.document_id = $1 order by c.embedding <=> centroid.e limit $3`,
      [docId, nearDocId, limit],
    );
    rows.sort((a, b) => a.ord - b.ord);
  } else {
    rows = await q.query("select id, ord, content, document_id from public.chunks where document_id = $1 order by ord limit $2", [docId, limit]);
  }
  return rows.map((r) => ({ id: r.id, ord: r.ord, content: r.content, documentId: r.document_id, label: `${prefix}${r.ord + 1}` }));
}

/** Match job: structured-output LLM call + citation validation, stored as a report. */
export async function runMatch(deps: Deps, job: { user_id: string; payload: Record<string, unknown> }, ctx: CallCtx) {
  const userId = job.user_id;
  const resume = await loadDoc(deps.db, userId, String(job.payload.resumeId), "resume");
  const jd = await loadDoc(deps.db, userId, String(job.payload.jdId), "jd");
  const resumeChunks = await loadChunks(deps.db, resume.id, "R", MAX_RESUME_CHUNKS, jd.id);
  const jdChunks = await loadChunks(deps.db, jd.id, "J", MAX_JD_CHUNKS);

  const hint: MatchHint = {
    task: "match",
    resumeChunks: resumeChunks.map((c) => ({ id: c.label, content: c.content })),
    jdChunks: jdChunks.map((c) => ({ id: c.label, content: c.content })),
  };
  const { data, model } = await deps.llm.json({
    ctx,
    purpose: "match",
    promptVersion: MATCH_PROMPT_VERSION,
    system: MATCH_SYSTEM,
    prompt: matchPrompt(resume.title, resumeChunks, jd.title, jdChunks),
    schema: MatchReport,
    jsonSchema: MATCH_JSON_SCHEMA,
    hint,
  });

  const byLabel = new Map(resumeChunks.map((c) => [c.label, c]));
  const { report, citations } = validateCitations(data, byLabel);
  const [row] = await deps.db.query<{ id: string }>(
    `insert into public.match_reports (user_id, resume_id, jd_id, score, report, model, prompt_version, citations_total, citations_valid)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id`,
    [userId, resume.id, jd.id, report.score, JSON.stringify(report), model, MATCH_PROMPT_VERSION, citations.total, citations.valid],
  );
  return { reportId: row!.id, score: report.score, citations };
}

export async function getReport(q: Queryable, userId: string, id: string): Promise<MatchReportDto> {
  const [r] = await q.query<{
    id: string; resume_id: string; jd_id: string; score: number; report: MatchReport; model: string;
    citations_total: number; citations_valid: number; created_at: Date; resume_title: string; jd_title: string;
  }>(
    `select m.*, r.title as resume_title, j.title as jd_title from public.match_reports m
       join public.documents r on r.id = m.resume_id join public.documents j on j.id = m.jd_id
      where m.id = $1 and m.user_id = $2`,
    [id, userId],
  );
  if (!r) throw new AppError("NOT_FOUND", "Report not found");
  const chunkIds = [...new Set([...r.report.mustHave, ...r.report.niceToHave].flatMap((x) => x.evidence.map((e) => e.chunkId)))];
  const chunks = chunkIds.length
    ? await q.query<{ id: string; document_id: string; ord: number; content: string; title: string }>(
        `select c.id, c.document_id, c.ord, c.content, d.title from public.chunks c join public.documents d on d.id = c.document_id
          where c.id = any($1::uuid[])`,
        [chunkIds],
      )
    : [];
  return {
    id: r.id,
    resumeId: r.resume_id,
    jdId: r.jd_id,
    resumeTitle: r.resume_title,
    jdTitle: r.jd_title,
    score: r.score,
    report: r.report,
    citations: { total: r.citations_total, valid: r.citations_valid },
    chunks: chunks.map((c) => ({ chunkId: c.id, documentId: c.document_id, documentTitle: c.title, ord: c.ord, content: c.content })),
    model: r.model,
    createdAt: new Date(r.created_at).toISOString(),
  };
}

/**
 * Grounded tailoring: the model proposes bullets; each is verified against its cited resume
 * chunk. Unsupported bullets are refused, never shown as suggestions.
 */
export async function tailor(deps: Deps, userId: string, reportId: string, ctx: CallCtx): Promise<TailorResultDto & { proposed: number }> {
  const report = await getReport(deps.db, userId, reportId);
  const resumeChunks = await loadChunks(deps.db, report.resumeId, "R", MAX_RESUME_CHUNKS, report.jdId);
  const requirements = [...report.report.mustHave, ...report.report.niceToHave]
    .sort((a, b) => (a.status === "met" ? 1 : 0) - (b.status === "met" ? 1 : 0))
    .map((r) => r.requirement)
    .slice(0, 10);

  const hint: TailorHint = { task: "tailor", resumeChunks: resumeChunks.map((c) => ({ id: c.label, content: c.content })), requirements };
  const { data, model } = await deps.llm.json({
    ctx,
    purpose: "tailor",
    promptVersion: TAILOR_PROMPT_VERSION,
    system: TAILOR_SYSTEM,
    prompt: tailorPrompt(report.resumeTitle, resumeChunks, requirements),
    schema: TailorOutput,
    jsonSchema: TAILOR_JSON_SCHEMA,
    hint,
  });

  const byLabel = new Map(resumeChunks.map((c) => [c.label, c]));
  const bullets: TailorResultDto["bullets"] = [];
  const refused: TailorResultDto["refused"] = [];
  for (const b of data.bullets) {
    const v = checkBullet(b, byLabel);
    if (v.ok) {
      const chunk: CitedChunk = { chunkId: v.chunk.id, documentId: v.chunk.documentId, documentTitle: report.resumeTitle, ord: v.chunk.ord, content: v.chunk.content };
      bullets.push({ ...b, sourceChunkId: v.chunk.id, chunk });
    } else {
      refused.push({ text: b.text, reason: v.reason });
    }
  }
  const [row] = await deps.db.query<{ id: string }>(
    "insert into public.tailorings (user_id, report_id, bullets, refused, model) values ($1,$2,$3,$4,$5) returning id",
    [userId, reportId, JSON.stringify(bullets), JSON.stringify(refused), model],
  );
  return { id: row!.id, bullets, refused, proposed: data.bullets.length };
}
