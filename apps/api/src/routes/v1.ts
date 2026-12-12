import { randomUUID } from "node:crypto";
import type { Context, Hono } from "hono";
import { streamSSE } from "hono/streaming";
import {
  ChatInput,
  CreateApplicationInput,
  CreateJdInput,
  CreateMatchInput,
  IdParam,
  MetricsQuery,
  UpdateApplicationInput,
  UploadResumeFields,
  type ApplicationDto,
  type DocumentDto,
  type JobDto,
  type MeDto,
} from "@hirelens/shared";
import { callCtx, type AppEnv } from "../app.js";
import type { Deps } from "../deps.js";
import type { Queryable } from "../db/index.js";
import { AppError } from "../lib/errors.js";
import { sniffMime } from "../lib/parse.js";
import { sha256 } from "../lib/text.js";
import { jsonBody, parse } from "../lib/validate.js";
import { streamChat } from "../services/chat.js";
import { hitRateLimit, tokensUsedToday } from "../services/limits.js";
import { getReport, tailor } from "../services/match.js";
import { getMetrics } from "../services/metrics.js";
import { MATCH_PROMPT_VERSION } from "../services/prompts.js";
import { enqueue, type JobRow } from "../services/queue.js";

type C = Context<AppEnv>;

const toDoc = (r: Record<string, unknown>): DocumentDto => ({
  id: String(r.id),
  kind: r.kind as DocumentDto["kind"],
  title: String(r.title),
  source: r.source as DocumentDto["source"],
  status: r.status as DocumentDto["status"],
  error: (r.error as string | null) ?? null,
  injectionFlags: Number(r.injection_flags ?? 0),
  isDemo: Boolean(r.is_demo),
  createdAt: new Date(r.created_at as string).toISOString(),
});

const toJob = (r: JobRow): JobDto => ({
  id: r.id,
  type: r.type,
  status: r.status,
  attempts: r.attempts,
  lastError: r.last_error,
  result: r.result,
});

const toApp = (r: Record<string, unknown>): ApplicationDto => ({
  id: String(r.id),
  company: String(r.company),
  role: String(r.role),
  status: r.status as ApplicationDto["status"],
  score: r.score === null ? null : Number(r.score),
  reportId: (r.report_id as string | null) ?? null,
  notes: (r.notes as string | null) ?? null,
  createdAt: new Date(r.created_at as string).toISOString(),
  updatedAt: new Date(r.updated_at as string).toISOString(),
});

export function registerRoutes(app: Hono<AppEnv>, deps: Deps) {
  const p = (c: C) => c.get("principal");
  const writable = (c: C) => {
    if (p(c).demo) throw new AppError("DEMO_READ_ONLY", "Demo mode is read-only. Sign in to upload your own documents.");
  };
  const llmLimit = (c: C) => hitRateLimit(deps.db, p(c).subject, "llm", deps.env.LLM_RATE_LIMIT_PER_MINUTE);
  const asUser = <T>(c: C, fn: (q: Queryable) => Promise<T>) => deps.db.asUser(p(c).userId, fn);

  // ---------- me ----------
  app.get("/v1/me", async (c) => {
    const pr = p(c);
    const body: MeDto = {
      userId: pr.userId,
      demo: pr.demo,
      isAdmin: pr.isAdmin,
      budget: { dailyTokens: pr.budget, usedToday: await tokensUsedToday(deps.db, pr.subject) },
    };
    return c.json(body);
  });

  // ---------- documents ----------
  app.get("/v1/documents", async (c) => {
    const rows = await asUser(c, (q) => q.query("select * from public.documents where user_id = $1 order by created_at desc limit 100", [p(c).userId]));
    return c.json({ documents: rows.map(toDoc) });
  });

  app.post("/v1/documents", async (c) => {
    writable(c);
    const userId = p(c).userId;
    const isMultipart = (c.req.header("content-type") ?? "").includes("multipart/form-data");
    const docId = randomUUID();
    let insert: { kind: string; title: string; source: string; storagePath?: string; sourceUrl?: string; mime?: string; rawText?: string; hash: string };

    if (isMultipart) {
      const form = await c.req.parseBody();
      const fields = parse(UploadResumeFields, { kind: form.kind, title: form.title });
      const file = form.file;
      if (!(file instanceof File)) throw new AppError("BAD_REQUEST", "Attach a PDF or DOCX file in the 'file' field");
      if (file.size > deps.env.MAX_UPLOAD_BYTES) throw new AppError("PAYLOAD_TOO_LARGE", `Max file size is ${Math.round(deps.env.MAX_UPLOAD_BYTES / 1024 / 1024)} MB`);
      const bytes = new Uint8Array(await file.arrayBuffer());
      const mime = sniffMime(bytes);
      if (!mime) throw new AppError("UNSUPPORTED_MEDIA", "Only PDF and DOCX files are supported");
      const hash = sha256(Buffer.from(bytes));
      const safeName = file.name.replace(/[^\w.-]+/g, "_").slice(-80) || "resume";
      const storagePath = `${userId}/${docId}/${safeName}`;
      const existing = await findDuplicate(userId, "resume", hash);
      if (existing) return c.json(existing, 200);
      await deps.storage.put(storagePath, bytes, mime);
      insert = { kind: fields.kind, title: fields.title, source: "upload", storagePath, mime, hash };
    } else {
      const body = parse(CreateJdInput, await jsonBody(c.req));
      const hash = sha256(body.text ?? body.url!);
      const existing = await findDuplicate(userId, "jd", hash);
      if (existing) return c.json(existing, 200);
      insert = body.text
        ? { kind: "jd", title: body.title, source: "paste", rawText: body.text, hash }
        : { kind: "jd", title: body.title, source: "url", sourceUrl: body.url!, hash };
    }

    const out = await asUser(c, async (q) => {
      const [doc] = await q.query(
        `insert into public.documents (id, user_id, kind, title, source, storage_path, source_url, mime_type, raw_text, content_hash)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning *`,
        [docId, userId, insert.kind, insert.title, insert.source, insert.storagePath ?? null, insert.sourceUrl ?? null, insert.mime ?? null, insert.rawText ?? null, insert.hash],
      );
      const { job } = await enqueue(q, {
        userId,
        type: "ingest",
        payload: { documentId: docId },
        idempotencyKey: `ingest:${docId}`,
        maxAttempts: deps.env.JOB_MAX_ATTEMPTS,
      });
      return { document: toDoc(doc!), job: toJob(job) };
    });
    deps.kickWorker();
    return c.json(out, 202);
  });

  async function findDuplicate(userId: string, kind: string, hash: string) {
    const [doc] = await deps.db.asUser(userId, (q) =>
      q.query("select * from public.documents where user_id = $1 and kind = $2 and content_hash = $3 and status <> 'failed' limit 1", [userId, kind, hash]),
    );
    if (!doc) return null;
    const [job] = await deps.db.asUser(userId, (q) => q.query<JobRow>("select * from public.jobs where idempotency_key = $1", [`ingest:${doc.id}`]));
    return { document: toDoc(doc), job: job ? toJob(job) : null, duplicate: true };
  }

  app.delete("/v1/documents/:id", async (c) => {
    writable(c);
    const { id } = parse(IdParam, c.req.param());
    const [doc] = await asUser(c, (q) => q.query<{ storage_path: string | null }>("delete from public.documents where id = $1 and user_id = $2 returning storage_path", [id, p(c).userId]));
    if (!doc) throw new AppError("NOT_FOUND", "Document not found");
    if (doc.storage_path) await deps.storage.remove(doc.storage_path).catch(() => undefined);
    return c.body(null, 204);
  });

  // ---------- jobs ----------
  app.get("/v1/jobs/:id", async (c) => {
    const { id } = parse(IdParam, c.req.param());
    const [job] = await asUser(c, (q) => q.query<JobRow>("select * from public.jobs where id = $1 and user_id = $2", [id, p(c).userId]));
    if (!job) throw new AppError("NOT_FOUND", "Job not found");
    return c.json({ job: toJob(job) });
  });

  // ---------- matches ----------
  app.post("/v1/matches", async (c) => {
    writable(c);
    await llmLimit(c);
    const userId = p(c).userId;
    const body = parse(CreateMatchInput, await jsonBody(c.req));
    const job = await asUser(c, async (q) => {
      const docs = await q.query<{ id: string; kind: string; status: string }>("select id, kind, status from public.documents where id = any($1::uuid[]) and user_id = $2", [
        [body.resumeId, body.jdId],
        userId,
      ]);
      const resume = docs.find((d) => d.id === body.resumeId && d.kind === "resume");
      const jd = docs.find((d) => d.id === body.jdId && d.kind === "jd");
      if (!resume || !jd) throw new AppError("NOT_FOUND", "Pick one of your resumes and one of your job descriptions");
      if (resume.status !== "ready" || jd.status !== "ready") throw new AppError("CONFLICT", "Both documents must finish processing first");
      const key = `match:${userId}:${body.resumeId}:${body.jdId}:${MATCH_PROMPT_VERSION}`;
      const { job } = await enqueue(q, { userId, type: "match", payload: body, idempotencyKey: key, maxAttempts: deps.env.JOB_MAX_ATTEMPTS });
      if (job.status === "failed" || job.status === "dead") {
        // explicit user retry of a dead-lettered match
        const [again] = await q.query<JobRow>(
          "update public.jobs set status = 'queued', attempts = 0, run_at = now(), last_error = null, updated_at = now() where id = $1 returning *",
          [job.id],
        );
        return again!;
      }
      return job;
    });
    deps.kickWorker();
    return c.json({ job: toJob(job) }, 202);
  });

  app.get("/v1/matches", async (c) => {
    const rows = await asUser(c, (q) =>
      q.query(
        `select m.id, m.score, m.created_at, m.resume_id, m.jd_id, r.title as resume_title, j.title as jd_title
           from public.match_reports m join public.documents r on r.id = m.resume_id join public.documents j on j.id = m.jd_id
          where m.user_id = $1 order by m.created_at desc limit 100`,
        [p(c).userId],
      ),
    );
    return c.json({
      matches: rows.map((r) => ({
        id: r.id,
        score: Number(r.score),
        resumeId: r.resume_id,
        jdId: r.jd_id,
        resumeTitle: r.resume_title,
        jdTitle: r.jd_title,
        createdAt: new Date(r.created_at as string).toISOString(),
      })),
    });
  });

  app.get("/v1/matches/:id", async (c) => {
    const { id } = parse(IdParam, c.req.param());
    return c.json({ report: await asUser(c, (q) => getReport(q, p(c).userId, id)) });
  });

  app.post("/v1/matches/:id/tailor", async (c) => {
    await llmLimit(c);
    const { id } = parse(IdParam, c.req.param());
    const { proposed: _proposed, ...result } = await tailor(deps, p(c).userId, id, callCtx(p(c), c.get("requestId")));
    return c.json({ tailoring: result });
  });

  // ---------- chat (SSE) ----------
  app.post("/v1/chat", async (c) => {
    await llmLimit(c);
    const body = parse(ChatInput, await jsonBody(c.req));
    const pr = p(c);
    const threadId = body.threadId ?? randomUUID();
    const requestId = c.get("requestId");
    return streamSSE(c, async (stream) => {
      try {
        await stream.writeSSE({ event: "meta", data: JSON.stringify({ threadId, requestId }) });
        const { citations } = await streamChat(
          deps,
          { userId: pr.userId, threadId, message: body.message, documentIds: body.documentIds, ctx: callCtx(pr, requestId), persist: !pr.demo },
          {
            onSources: (sources) => stream.writeSSE({ event: "sources", data: JSON.stringify(sources) }),
            onDelta: (text) => stream.writeSSE({ event: "delta", data: JSON.stringify({ text }) }),
          },
        );
        await stream.writeSSE({ event: "done", data: JSON.stringify({ citations: citations.map((s) => s.label) }) });
      } catch (e) {
        const err = e instanceof AppError ? e : new AppError("UPSTREAM_ERROR", "The model failed to answer. Try again.");
        c.get("log").error({ err: e }, "chat_failed");
        await stream.writeSSE({ event: "error", data: JSON.stringify({ code: err.code, message: err.message, requestId }) });
      }
    });
  });

  // ---------- tracker ----------
  app.get("/v1/applications", async (c) => {
    const rows = await asUser(c, (q) => q.query("select * from public.applications where user_id = $1 order by created_at desc limit 200", [p(c).userId]));
    return c.json({ applications: rows.map(toApp) });
  });

  app.post("/v1/applications", async (c) => {
    writable(c);
    const body = parse(CreateApplicationInput, await jsonBody(c.req));
    const userId = p(c).userId;
    const row = await asUser(c, async (q) => {
      const [rep] = await q.query<{ jd_id: string; score: number }>("select jd_id, score from public.match_reports where id = $1 and user_id = $2", [body.reportId, userId]);
      if (!rep) throw new AppError("NOT_FOUND", "Report not found");
      const [existing] = await q.query("select * from public.applications where report_id = $1 and user_id = $2", [body.reportId, userId]);
      if (existing) return existing;
      const [created] = await q.query(
        "insert into public.applications (user_id, jd_id, report_id, company, role, score) values ($1,$2,$3,$4,$5,$6) returning *",
        [userId, rep.jd_id, body.reportId, body.company, body.role, rep.score],
      );
      return created!;
    });
    return c.json({ application: toApp(row) }, 201);
  });

  app.patch("/v1/applications/:id", async (c) => {
    writable(c);
    const { id } = parse(IdParam, c.req.param());
    const body = parse(UpdateApplicationInput, await jsonBody(c.req));
    const [row] = await asUser(c, (q) =>
      q.query(
        `update public.applications set status = coalesce($3, status), notes = coalesce($4, notes), updated_at = now()
          where id = $1 and user_id = $2 returning *`,
        [id, p(c).userId, body.status ?? null, body.notes ?? null],
      ),
    );
    if (!row) throw new AppError("NOT_FOUND", "Application not found");
    return c.json({ application: toApp(row) });
  });

  // ---------- metrics ----------
  app.get("/v1/metrics", async (c) => {
    const query = parse(MetricsQuery, c.req.query());
    if (query.scope === "global") {
      if (!p(c).isAdmin) throw new AppError("FORBIDDEN", "Global metrics are for admins");
      return c.json({ metrics: await getMetrics(deps.db, null, query.days) });
    }
    // Demo visitors see the demo account's metrics (seeded by running the real pipeline).
    return c.json({ metrics: await asUser(c, (q) => getMetrics(q, p(c).userId, query.days)) });
  });
}
