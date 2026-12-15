import { contactFromResume, openLiveSession, renderPdf, tailoredResumeFile, type LiveRequest } from "../services/live.js";
import { adminAlerts } from "../services/ops-alerts.js";
import { extractResumeStyle } from "../lib/resume-style.js";
import { randomUUID } from "node:crypto";
import type { Context, Hono } from "hono";
import { streamSSE } from "hono/streaming";
import {
  ChatInput,
  ClaimReferralInput,
  KitInput,
  ConfirmApplyAiInput,
  DeleteAccountInput,
  CreateApplicationInput,
  CreateJdInput,
  CreateMatchInput,
  IdParam,
  MatchPostingInput,
  MetricsQuery,
  PostingSearchQuery,
  PostingsForResumeInput,
  SaveChatInput,
  StartApplyAiInput,
  TailoredResumeInput,
  UpdateApplicationInput,
  Uuid,
  UploadResumeFields,
  type ApplicationDto,
  type MatchReport,
  type ReferralMeDto,
  type ConnectorStatusDto,
  type ConnectorClient,
  KIT_STEPS,
  type KitProgressDto,
  type KitStep,
  CONNECTOR_CLIENTS,
  type KitDto,
  type StartApplyAiDto,
  normalizeReferralCode,
  type DocumentDto,
  type JobDto,
  type HomeDto,
  type PostingDto,
  type SuggestionActionDto,
  type MeDto,
  type LiveSessionDto,
  type ResumeStyle,
  ApplyDetails,
  applyFormUrl,
  ExtraStatusInput,
  SuggestExtrasInput,
  type ExtraSource,
  type ProfileExtraDto,
  suggestDetails,
  originalScoresHigher,
} from "@hirelens/shared";
import { callCtx, type AppEnv } from "../app.js";
import type { Deps } from "../deps.js";
import type { Queryable } from "../db/index.js";
import { AppError } from "../lib/errors.js";
import { extractText, sniffMime } from "../lib/parse.js";
import { sha256 } from "../lib/text.js";
import { jsonBody, parse } from "../lib/validate.js";
import { requireKitAllowance } from "./billing.js";
import { streamChat } from "../services/chat.js";
import { extrasBlock, suggestExtras } from "../services/extras.js";
import { assembleKit, writeKitNote, writeKitResume, type KitNotePart, type KitResumePart } from "../services/kit.js";
import { registerMcp } from "./mcp.js";
import { randomInt } from "node:crypto";
import { PROVIDERS, SHARE_TTL_DAYS, buildApplyPrompt, newApplyCode, newShareToken, parseConfirmation } from "../services/apply.js";
import { hitRateLimit, tokensUsedToday } from "../services/limits.js";
import { getReport, tailor } from "../services/match.js";
import { getMetrics } from "../services/metrics.js";
import { CONVERSE_JSON_SCHEMA, CONVERSE_PROMPT_VERSION, CONVERSE_SYSTEM, MATCH_PROMPT_VERSION, conversePrompt } from "../services/prompts.js";
import { ConverseOutput, HELP_TEXT, guessSearch, requestedCount, routeIntent } from "../pool/assistant.js";
import { careerMap } from "../pool/suggest.js";
import { getPosting, poolStats, postingToJd, postingsForResume, resumeProfile, searchForResume, searchPostings } from "../pool/search.js";
import { countryShort, homeFromResume, homeFromTimeZone, wantsAbroad } from "../pool/geo.js";
import { poolEvents, type PoolChange } from "../pool/events.js";
import { resumeSuggestions } from "../pool/suggest.js";
import { enqueue, type JobRow } from "../services/queue.js";
import { z } from "zod";

const ImportPostingsInput = z.object({
  source: z.string().trim().regex(/^[a-z0-9][a-z0-9:_-]{1,40}$/),
  postings: z
    .array(
      z.object({
        externalId: z.string().trim().min(1).max(200),
        title: z.string().trim().min(1).max(300),
        company: z.string().trim().max(200).default(""),
        location: z.string().trim().max(200).default(""),
        remote: z.boolean().default(false),
        country: z.string().trim().max(8).nullish(),
        url: z.string().url().max(1000),
        description: z.string().max(50_000).default(""),
        tags: z.array(z.string().max(60)).max(30).default([]),
        postedAt: z.string().datetime({ offset: true }).nullish(),
      }),
    )
    .min(1)
    .max(5000),
});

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
  postingId: (r.posting_id as string | null) ?? null,
});

const toJob = (r: JobRow): JobDto => ({
  id: r.id,
  type: r.type,
  status: r.status,
  attempts: r.attempts,
  lastError: r.last_error,
  result: r.result,
});

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
const toApp = (r: Record<string, unknown>): ApplicationDto => ({
  id: String(r.id),
  company: String(r.company),
  role: String(r.role),
  status: r.status as ApplicationDto["status"],
  score: num(r.base_score ?? r.score),
  reportId: ((r.base_report_id ?? r.report_id) as string | null) ?? null,
  resumeId: (r.resume_id as string | null) ?? null,
  notes: (r.notes as string | null) ?? null,
  createdAt: new Date(r.created_at as string).toISOString(),
  updatedAt: new Date(r.updated_at as string).toISOString(),
  via: (r.via as ApplicationDto["via"]) ?? "manual",
  provider: (r.ai_provider as ApplicationDto["provider"]) ?? null,
  postingId: (r.posting_id as string | null) ?? null,
  jobCode: (r.job_code as string | null) ?? null,
  jobUrl: (r.job_url as string | null) ?? null,
  aiEstimate: num(r.ai_estimate),
  tailoredScore: num(r.t_score ?? r.tailored_score),
  tailoredReportId: ((r.t_report_id ?? r.tailored_report_id) as string | null) ?? null,
  tailored: Boolean(r.tailored_doc_id),
  rescoring: Boolean(r.rescoring),
  appliedAt: r.applied_at ? new Date(r.applied_at as string).toISOString() : null,
  queuedAt: r.queued_at ? new Date(r.queued_at as string).toISOString() : null,
  hasKit: Boolean(r.kit),
});

/** Applications with live scores: the original-resume match and Hirelens AI's re-score of the tailored resume. */
const APP_SELECT = `
  select a.*, po.job_code, po.url as job_url, b.id as base_report_id, coalesce(a.score, b.score) as base_score,
         t.id as t_report_id, t.score as t_score,
         (((a.tailored_doc_id is not null and t.id is null) or coalesce(a.score, b.score) is null) and exists (
            select 1 from public.jobs jb where jb.user_id = a.user_id and jb.type = 'match'
               and jb.status in ('queued', 'running')
               and (jb.payload->>'resumeId' = a.tailored_doc_id::text
                    or (jb.payload->>'resumeId' = a.resume_id::text and exists (
                          select 1 from public.documents jd where jd.id::text = jb.payload->>'jdId' and jd.posting_id = a.posting_id))))) as rescoring
    from public.applications a
    left join public.postings po on po.id = a.posting_id
    left join lateral (
      select m.id, m.score from public.match_reports m join public.documents jd on jd.id = m.jd_id
       where a.report_id is null and m.user_id = a.user_id and m.resume_id = a.resume_id and jd.posting_id = a.posting_id
       order by m.created_at desc limit 1) b on true
    left join lateral (
      select m.id, m.score from public.match_reports m
       where m.user_id = a.user_id and m.resume_id = a.tailored_doc_id order by m.created_at desc limit 1) t on true`;

export function registerRoutes(app: Hono<AppEnv>, deps: Deps) {
  const p = (c: C) => c.get("principal");
  const writable = (c: C) => {
    if (p(c).demo) throw new AppError("DEMO_READ_ONLY", "Demo mode is read-only. Sign in to upload your own documents.");
  };
  const llmLimit = (c: C) => hitRateLimit(deps.db, p(c).subject, "llm", deps.env.LLM_RATE_LIMIT_PER_MINUTE);
  const asUser = <T>(c: C, fn: (q: Queryable) => Promise<T>) => deps.db.asUser(p(c).userId, fn);

  /**
   * Where the user works from: their own choice (x-home-country), else the location in their latest
   * resume, else their device's time zone (x-timezone). Null when none of these tells us.
   */
  const resolveHome = async (c: C): Promise<HomeDto | null> => {
    const choice = c.req.header("x-home-country")?.trim().toUpperCase();
    if (choice && /^[A-Z]{2}$/.test(choice)) return { code: choice, name: countryShort(choice), from: "choice" };
    const [r] = await asUser(c, (q) =>
      q.query<{ raw_text: string | null }>(
        "select raw_text from public.documents where user_id = $1 and kind = 'resume' and source <> 'tailored' and status = 'ready' order by created_at desc limit 1",
        [p(c).userId],
      ),
    );
    const fromResume = homeFromResume(r?.raw_text ?? "");
    if (fromResume) return { code: fromResume, name: countryShort(fromResume), from: "resume" };
    const fromTz = homeFromTimeZone(c.req.header("x-timezone"));
    return fromTz ? { code: fromTz, name: countryShort(fromTz), from: "timezone" } : null;
  };

  // ---------- me ----------
  app.get("/v1/me", async (c) => {
    const pr = p(c);
    const body: MeDto = {
      userId: pr.userId,
      demo: pr.demo,
      isAdmin: pr.isAdmin,
      budget: { dailyTokens: pr.budget, usedToday: await tokensUsedToday(deps.db, pr.subject) },
      home: await resolveHome(c),
      ...(pr.isAdmin ? { adminAlerts: await adminAlerts(deps.db) } : {}),
    };
    return c.json(body);
  });

  // Delete the account and everything in it (DPDP Act / GDPR erasure). The user types their email to confirm.
  app.delete("/v1/me", async (c) => {
    writable(c);
    const pr = p(c);
    const { confirm } = parse(DeleteAccountInput, await jsonBody(c.req));
    if (!pr.email || confirm.trim().toLowerCase() !== pr.email.toLowerCase())
      throw new AppError("BAD_REQUEST", "Type the email address of this account to confirm.");
    const userId = pr.userId;
    const files = await deps.db.query<{ storage_path: string }>("select storage_path from public.documents where user_id = $1 and storage_path is not null", [userId]);
    for (const f of files) await deps.storage.remove(f.storage_path).catch(() => undefined);
    await deps.db.tx(async (q) => {
      for (const sql of [
        "delete from public.applications where user_id = $1",
        "delete from public.tailorings where user_id = $1",
        "delete from public.match_reports where user_id = $1",
        "delete from public.documents where user_id = $1",
        "delete from public.jobs where user_id = $1",
        "delete from public.chat_messages where user_id = $1",
        "delete from public.chats where user_id = $1",
        "delete from public.chat_tombstones where user_id = $1",
        "delete from public.llm_calls where user_id = $1",
        "delete from public.referrals where referred_user_id = $1 or referrer_user_id = $1",
        "delete from public.referral_codes where user_id = $1",
        "delete from public.passes where user_id = $1",
        "delete from public.profile_extras where user_id = $1",
        "delete from public.referral_earnings where referred_user_id = $1 or referrer_user_id = $1",
        "delete from public.connector_keys where user_id = $1",
        "delete from public.signup_sources where user_id = $1",
        "delete from public.token_usage_daily where subject = $1::text",
        "delete from public.rate_limits where subject = $1::text",
      ])
        await q.query(sql, [userId]);
    });
    // Finally the sign-in itself (Supabase Auth). Data above is already gone if this step fails.
    let signInRemoved = deps.env.AUTH_MODE !== "supabase";
    if (deps.env.AUTH_MODE === "supabase" && deps.env.SUPABASE_URL && deps.env.SUPABASE_SERVICE_ROLE_KEY) {
      const key = deps.env.SUPABASE_SERVICE_ROLE_KEY;
      const res = await fetch(`${deps.env.SUPABASE_URL}/auth/v1/admin/users/${userId}`, {
        method: "DELETE",
        headers: { apikey: key, ...(key.split(".").length === 3 ? { authorization: `Bearer ${key}` } : {}) },
      }).catch(() => null);
      signInRemoved = Boolean(res && (res.ok || res.status === 404));
      if (!signInRemoved) c.get("log").error({ status: res?.status }, "account_auth_delete_failed");
    }
    return c.json({ deleted: true, signInRemoved });
  });

  // ---------- documents ----------
  app.get("/v1/documents", async (c) => {
    const rows = await asUser(c, (q) => q.query("select * from public.documents where user_id = $1 and source <> 'tailored' order by created_at desc limit 100", [p(c).userId]));
    return c.json({ documents: rows.map(toDoc) });
  });

  /** Storage caps per account (free database and file storage are shared by everyone). */
  async function assertDocQuota(userId: string, upload: boolean) {
    const [r] = await deps.db.query<{ total: number; up: number }>(
      "select count(*)::int as total, count(*) filter (where source = 'upload')::int as up from public.documents where user_id = $1",
      [userId],
    );
    if (Number(r?.total ?? 0) >= deps.env.MAX_DOCUMENTS_PER_USER)
      throw new AppError("PAYLOAD_TOO_LARGE", `You have ${r?.total} saved documents, the most an account can keep. Remove some in Documents first.`);
    if (upload && Number(r?.up ?? 0) >= deps.env.MAX_UPLOADS_PER_USER)
      throw new AppError("PAYLOAD_TOO_LARGE", `You have ${r?.up} uploaded files, the most an account can keep. Remove old resumes in Documents first.`);
  }

  app.post("/v1/documents", async (c) => {
    writable(c);
    const userId = p(c).userId;
    await assertDocQuota(userId, (c.req.header("content-type") ?? "").includes("multipart/form-data"));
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

  /** The original uploaded file (owner only), so the app can show it in a new tab. Text-only docs come back as plain text. */
  app.get("/v1/documents/:id/file", async (c) => {
    const { id } = parse(IdParam, c.req.param());
    const [doc] = await asUser(c, (q) =>
      q.query<{ title: string; storage_path: string | null; mime_type: string | null; raw_text: string | null }>(
        "select title, storage_path, mime_type, raw_text from public.documents where id = $1 and user_id = $2",
        [id, p(c).userId],
      ),
    );
    if (!doc) throw new AppError("NOT_FOUND", "Document not found");
    const name = doc.title.replace(/[^\w .-]+/g, "_").slice(0, 120) || "document";
    if (!doc.storage_path) {
      return new Response(doc.raw_text ?? "", { headers: { "content-type": "text/plain; charset=utf-8", "content-disposition": `inline; filename="${name}.txt"`, "cache-control": "private, no-store" } });
    }
    let bytes: Uint8Array;
    try {
      bytes = await deps.storage.get(doc.storage_path);
    } catch (e) {
      if (!(e instanceof AppError && e.code === "NOT_FOUND") && !/ENOENT/.test((e as Error).message)) throw e;
      // The original file isn't in this server's storage (e.g. uploaded from a local dev server):
      // show the text we extracted from it rather than an error.
      c.get("log").warn({ documentId: id }, "document_file_missing");
      const note = `${doc.title}\n(The original file isn't stored on this server — showing the text Hirelens AI extracted from it. Re-upload the file to restore the original.)\n\n`;
      return new Response(note + (doc.raw_text ?? ""), {
        headers: { "content-type": "text/plain; charset=utf-8", "content-disposition": `inline; filename="${name}.txt"`, "cache-control": "private, no-store", "x-hirelens-fallback": "text" },
      });
    }
    const mime = doc.mime_type ?? "application/octet-stream";
    const ext = mime === "application/pdf" ? "pdf" : mime.includes("wordprocessingml") ? "docx" : "bin";
    return new Response(Buffer.from(bytes), {
      headers: { "content-type": mime, "content-disposition": `inline; filename="${name}.${ext}"`, "cache-control": "private, no-store", "x-content-type-options": "nosniff" },
    });
  });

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

  // ---------- saved chats (history follows the account across devices) ----------
  app.get("/v1/chats", async (c) => {
    const rows = await asUser(c, (q) =>
      q.query<{ id: string; title: string; updated_at: Date }>(
        "select id, title, updated_at from public.chats where user_id = $1 order by updated_at desc limit 100",
        [p(c).userId],
      ),
    );
    // Recently deleted ids, so other devices drop their cached copies.
    const gone = await deps.db.query<{ id: string }>(
      "select id from public.chat_tombstones where user_id = $1 and deleted_at > now() - interval '180 days' order by deleted_at desc limit 500",
      [p(c).userId],
    );
    return c.json({ chats: rows.map((r) => ({ id: r.id, title: r.title, updatedAt: new Date(r.updated_at).toISOString() })), deleted: gone.map((g) => g.id) });
  });

  app.get("/v1/chats/:id", async (c) => {
    const id = parse(Uuid, c.req.param("id"));
    const [r] = await asUser(c, (q) =>
      q.query<{ id: string; title: string; messages: unknown[]; updated_at: Date }>(
        "select id, title, messages, updated_at from public.chats where id = $1 and user_id = $2",
        [id, p(c).userId],
      ),
    );
    if (!r) throw new AppError("NOT_FOUND", "Chat not found");
    return c.json({ chat: { id: r.id, title: r.title, messages: r.messages, updatedAt: new Date(r.updated_at).toISOString() } });
  });

  app.put("/v1/chats/:id", async (c) => {
    const id = parse(Uuid, c.req.param("id"));
    const body = parse(SaveChatInput, await jsonBody(c.req));
    const json = JSON.stringify(body.messages);
    if (json.length > 600_000) throw new AppError("PAYLOAD_TOO_LARGE", "This chat is too long to save. Start a new chat.");
    const userId = p(c).userId;
    const [gone] = await deps.db.query("select 1 from public.chat_tombstones where user_id = $1 and id = $2", [userId, id]);
    if (gone) throw new AppError("CONFLICT", "This chat was deleted.", { deleted: true });
    const [cnt] = await deps.db.query<{ n: number; mine: boolean }>(
      "select count(*)::int as n, bool_or(id = $2) as mine from public.chats where user_id = $1",
      [userId, id],
    );
    if (!cnt?.mine && Number(cnt?.n ?? 0) >= deps.env.MAX_CHATS_PER_USER)
      throw new AppError("PAYLOAD_TOO_LARGE", `You have ${cnt?.n} saved chats, the most an account can keep. Delete some old chats first.`);
    await asUser(c, (q) =>
      q.query(
        `insert into public.chats (id, user_id, title, messages) values ($1, $2, $3, $4::jsonb)
         on conflict (id) do update set title = excluded.title, messages = excluded.messages, updated_at = now()
         where public.chats.user_id = excluded.user_id`,
        [id, userId, body.title, json],
      ),
    );
    return c.json({ ok: true });
  });

  app.delete("/v1/chats/:id", async (c) => {
    const id = parse(Uuid, c.req.param("id"));
    await asUser(c, (q) => q.query("delete from public.chats where id = $1 and user_id = $2", [id, p(c).userId]));
    await deps.db.query("insert into public.chat_tombstones (user_id, id) values ($1, $2) on conflict do nothing", [p(c).userId, id]);
    return c.body(null, 204);
  });

  // ---------- chat (SSE) ----------
  app.post("/v1/chat", async (c) => {
    const body = parse(ChatInput, await jsonBody(c.req));
    const pr = p(c);
    const threadId = body.threadId ?? randomUUID();
    const requestId = c.get("requestId");
    return streamSSE(c, async (stream) => {
      const say = (text: string) => stream.writeSSE({ event: "delta", data: JSON.stringify({ text }) });
      /** The resume to personalise with: the one the client picked, else the user's latest ready one. */
      const readyResumeId = async () => {
        if (body.resumeId) return body.resumeId;
        const [r] = await asUser(c, (q) =>
          q.query<{ id: string }>("select id from public.documents where user_id = $1 and kind = 'resume' and source <> 'tailored' and status = 'ready' order by created_at desc limit 1", [pr.userId]),
        );
        return r?.id;
      };
      // Location: jobs the user can take from their country come first, unless they ask for abroad
      // ("open to relocate", "jobs in Berlin"). Others still show, marked with where they are.
      const home = await resolveHome(c);
      const abroad = wantsAbroad(body.message, home?.code ?? null);
      const geo = { home: home?.code ?? null, abroad };
      const locationNote = (postings: PostingDto[]) => {
        if (!home || !postings.length) return "";
        const outside = postings.filter((x) => x.eligibility && !x.eligibility.eligible).length;
        if (abroad) return outside ? ` Including jobs outside ${home.name}, as you asked.` : "";
        const inside = postings.length - outside;
        return outside
          ? ` ${inside ? `Jobs you can take from ${home.name} come first; the` : "None of these are open to candidates in " + home.name + " — the"} ${outside} marked “outside ${home.name}” would need relocation.`
          : ` All of these are open to you from ${home.name}.`;
      };
      /** How many results the user asked for ("top 1", "best 3"); default 8. */
      const want = requestedCount(body.message);
      const limit = want ?? 8;
      /**
       * A direct answer for resume-ranked results: names the pick(s) with fit and why, and says plainly
       * when even the best fit is weak instead of presenting it as a good match.
       */
      const pickSummary = (postings: PostingDto[]): string => {
        const top = postings[0];
        if (!top || top.fit === undefined) return "";
        const why = (x: PostingDto) => {
          const skills = x.matchedSkills?.length ? ` — matches your ${x.matchedSkills.slice(0, 4).join(", ")}` : "";
          const where = x.eligibility && !x.eligibility.eligible ? ` (${x.eligibility.label}, outside ${home?.name ?? "your region"})` : "";
          return `${x.title} at ${x.company}: ${x.fit}% fit${skills}${where}`;
        };
        const lines =
          want && want <= 3
            ? `${want === 1 ? "Your best match" : `Your top ${postings.length}`}: ${postings.map((x, i) => (postings.length > 1 ? `${i + 1}. ${why(x)}` : why(x))).join(" · ")}.`
            : "";
        if (top.fit < 30)
          return `${lines ? `${lines} ` : ""}Honestly, nothing in the pool fits your resume closely yet — the best is only ${top.fit}% fit. Try naming a role or skill you want (e.g. “React developer”), include jobs abroad, or check back as new jobs arrive.`;
        return lines;
      };
      /** Keyword search; with a ready resume, the matches are ordered by fit. Streams the cards. */
      const showJobs = async (query: string, title?: string, opts: { byFit?: boolean } = {}) => {
        const resumeId = await readyResumeId();
        const found = resumeId
          ? await asUser(c, (q) => searchForResume(q, pr.userId, resumeId, query, limit, { ...geo, byFit: opts.byFit })).catch(() =>
              searchPostings(deps.db, { q: query, limit }, geo),
            )
          : await searchPostings(deps.db, { q: query, limit }, geo);
        const personal = found.postings.some((p) => p.fit !== undefined);
        await stream.writeSSE({
          event: "postings",
          data: JSON.stringify({ title: title ?? `Results for “${found.query}”${personal ? " · ranked for your resume" : ""}`, ...found, home, abroad }),
        });
        return { found, personal };
      };
      try {
        await stream.writeSSE({ event: "meta", data: JSON.stringify({ threadId, requestId }) });
        const intent = routeIntent(body.message);
        // Only questions answered by the LLM count against the LLM rate limit; job search is plain SQL.
        if (intent.kind === "ask_documents" || intent.kind === "converse") await llmLimit(c);
        await stream.writeSSE({ event: "intent", data: JSON.stringify({ kind: intent.kind }) });

        if (intent.kind === "help") {
          await say(HELP_TEXT);
        } else if (intent.kind === "job_code" || intent.kind === "find_jobs") {
          const q = intent.kind === "job_code" ? intent.code : intent.query;
          const ranked = await showJobs(q, intent.kind === "job_code" ? `Job ${intent.code}` : undefined, {
            byFit: intent.kind === "find_jobs" && intent.personal,
          });
          const summary = pickSummary(ranked.found.postings);
          await say(
            summary && intent.kind === "find_jobs" && (intent.personal || want)
              ? `${summary}${locationNote(ranked.found.postings)} Open a job and run “Match” for a scored, cited report.`
              : ranked.found.postings.length
              ? `Found ${ranked.found.total} posting${ranked.found.total === 1 ? "" : "s"} in the pool${ranked.found.total > ranked.found.postings.length ? ` — showing the top ${ranked.found.postings.length}` : ""}${ranked.personal ? (intent.kind === "find_jobs" && intent.personal ? ", ordered by how well they fit your resume" : ", ordered by match to your search and fit to your resume") : ""}.${locationNote(ranked.found.postings)} Open one to see details or run a match.`
              : intent.kind === "job_code"
                ? `No posting with ID ${intent.code} is in the pool (it may have expired).`
                : "Nothing in the pool matches that yet. Try broader keywords — new jobs arrive every couple of minutes.",
          );
        } else if (intent.kind === "converse") {
          const resumeId = await readyResumeId();
          const resume = resumeId ? await asUser(c, (q) => resumeProfile(q, pr.userId, resumeId)) : null;
          const [rawResume] = resumeId
            ? await asUser(c, (q) => q.query<{ raw_text: string | null }>("select raw_text from public.documents where id = $1 and user_id = $2", [resumeId, pr.userId]))
            : [];
          const careers = rawResume?.raw_text ? await careerMap(deps.db, rawResume.raw_text) : undefined;
          const [{ n } = { n: 0 }] = await deps.db.query<{ n: number }>("select count(*)::int as n from public.postings");
          const history = (body.history ?? []).filter((h) => h.text.trim()).slice(-6);
          const { data } = await deps.llm.json({
            ctx: callCtx(pr, requestId),
            purpose: "converse",
            promptVersion: CONVERSE_PROMPT_VERSION,
            system: CONVERSE_SYSTEM,
            prompt: conversePrompt({ message: body.message, history, resume, poolSize: Number(n), careers }),
            schema: ConverseOutput,
            jsonSchema: CONVERSE_JSON_SCHEMA,
            hint: { task: "converse", message: body.message, search: guessSearch(body.message) },
          });
          const search = data.search?.trim();
          if (search) {
            const ranked = await showJobs(search);
            await say(ranked.found.postings.length ? data.reply : `${data.reply}\n\nI couldn't find postings for “${search}” in the pool yet — try broader keywords.`);
          } else {
            await say(data.reply);
            if (!resume && /\b(resume|cv|fit|match)\b/i.test(data.reply)) await stream.writeSSE({ event: "action", data: JSON.stringify({ type: "need_resume" }) });
          }
        } else if (intent.kind === "jobs_for_resume") {
          const [latest] = body.resumeId
            ? [{ id: body.resumeId, status: "ready" }]
            : await asUser(c, (q) =>
                q.query<{ id: string; status: string }>(
                  "select id, status from public.documents where user_id = $1 and kind = 'resume' and source <> 'tailored' order by (status = 'ready') desc, created_at desc limit 1",
                  [pr.userId],
                ),
              );
          const resumeId = latest?.status === "ready" ? latest.id : undefined;
          if (latest?.status === "pending") {
            await say("Your resume is still being processed — give it a few seconds, then ask again.");
          } else if (!resumeId) {
            await stream.writeSSE({ event: "action", data: JSON.stringify({ type: "need_resume" }) });
            await say("Attach your resume first (the + button), then ask again and I'll rank the pool against it.");
          } else {
            const ranked = await asUser(c, (q) => postingsForResume(q, pr.userId, resumeId, 100, geo));
            const relevant = ranked.filter((x) => (x.fit ?? 0) >= 30);
            // "top 2 jobs for me" → show exactly that many (1–8).
            const postings = (relevant.length ? relevant : ranked).slice(0, limit);
            await stream.writeSSE({
              event: "postings",
              data: JSON.stringify({ title: "Closest to your resume", postings, total: relevant.length, query: "resume", kind: "resume", resumeId, home, abroad }),
            });
            await say(
              postings.length
                ? `${pickSummary(postings) || "Ranked by how many of your resume's skills each job asks for, plus semantic similarity."}${locationNote(postings)} Open a job and run “Match” for a scored, cited report.`
                : "No postings have embeddings yet — the pool embeds a batch every refresh. Try a keyword search meanwhile.",
            );
          }
        } else {
          const { citations } = await streamChat(
            deps,
            { userId: pr.userId, threadId, message: body.message, documentIds: body.documentIds, ctx: callCtx(pr, requestId), persist: !pr.demo },
            {
              onSources: async (sources) => {
                await stream.writeSSE({ event: "sources", data: JSON.stringify(sources) });
                if (!sources.length) await stream.writeSSE({ event: "action", data: JSON.stringify({ type: "need_resume" }) });
              },
              onDelta: (text) => say(text),
            },
          );
          await stream.writeSSE({ event: "done", data: JSON.stringify({ citations: citations.map((s) => s.label) }) });
          return;
        }
        await stream.writeSSE({ event: "done", data: JSON.stringify({ citations: [] }) });
      } catch (e) {
        const err = e instanceof AppError ? e : new AppError("UPSTREAM_ERROR", "Something failed while answering. Try again.");
        c.get("log").error({ err: e }, "chat_failed");
        await stream.writeSSE({ event: "error", data: JSON.stringify({ code: err.code, message: err.message, requestId }) });
      }
    });
  });

  // ---------- job pool ----------
  app.get("/v1/postings", async (c) => {
    const query = parse(PostingSearchQuery, c.req.query());
    const home = await resolveHome(c);
    const abroad = query.abroad ?? wantsAbroad(query.q ?? "", home?.code ?? null);
    return c.json({ ...(await searchPostings(deps.db, query, { home: home?.code ?? null, abroad })), home, abroad });
  });

  app.get("/v1/postings/stats", async (c) => c.json({ stats: await poolStats(deps.db) }));

  /**
   * Admin-only bulk import into the shared pool (e.g. a harvested postings file).
   * Data is sent in the request body, never committed to the repo. Idempotent:
   * re-importing the same externalIds updates rows instead of duplicating them.
   */
  app.post("/v1/admin/postings/import", async (c) => {
    if (!p(c).isAdmin) throw new AppError("FORBIDDEN", "Pool import is for admins");
    if (!deps.pool) throw new AppError("BAD_REQUEST", "Job pool is disabled");
    const body = parse(ImportPostingsInput, await jsonBody(c.req));
    const postings = body.postings.map((x) => ({
      externalId: x.externalId,
      title: x.title,
      company: x.company,
      location: x.location,
      remote: x.remote,
      country: x.country ?? null,
      url: x.url,
      description: x.description,
      tags: x.tags,
      postedAt: x.postedAt ? new Date(x.postedAt) : null,
    }));
    const inserted = await deps.pool.upsert(body.source, postings);
    await deps.db.query(
      "insert into public.ingest_runs (source, mode, page, fetched, inserted, ok, error, ms) values ($1,'new',1,$2,$3,true,null,0)",
      [body.source, postings.length, inserted],
    );
    if (inserted > 0) {
      const [row] = await deps.db.query<{ n: number }>("select count(*)::int as n from public.postings");
      poolEvents.emit("change", { total: Number(row?.n ?? 0), inserted, at: new Date().toISOString() } satisfies PoolChange);
    }
    return c.json({ source: body.source, received: postings.length, inserted, updated: postings.length - inserted });
  });

  /** Live pool size: pushed to the browser the moment a refresh adds (or prunes) postings. */
  app.get("/v1/postings/live", (c) =>
    streamSSE(c, async (stream) => {
      const send = (data: PoolChange) => stream.writeSSE({ event: "count", data: JSON.stringify(data) });
      const [row] = await deps.db.query<{ n: number }>("select count(*)::int as n from public.postings");
      await send({ total: Number(row?.n ?? 0), inserted: 0, at: new Date().toISOString() });
      const onChange = (d: PoolChange) => void send(d).catch(() => undefined);
      poolEvents.on("change", onChange);
      stream.onAbort(() => {
        poolEvents.off("change", onChange);
      });
      // Heartbeat keeps proxies (Render) from closing an idle stream.
      while (!stream.aborted) {
        await stream.sleep(25_000);
        if (!stream.aborted) await stream.writeSSE({ event: "ping", data: "{}" });
      }
      poolEvents.off("change", onChange);
    }),
  );

  /** Resume-aware job categories for the chips under the chat box. */
  /**
   * Quick actions + resume-based categories under the chat box, per user:
   * resume (or not), where they work from, how strong their local matches are, and their recent searches.
   */
  app.get("/v1/postings/suggestions", async (c) => {
    const raw = c.req.query("resumeId");
    const resumeId = raw ? parse(IdParam, { id: raw }).id : null;
    const userId = p(c).userId;
    const home = await resolveHome(c);
    const where = home?.name.replace(/^the /, "") ?? null;
    const actions: SuggestionActionDto[] = [];
    let base: { skills: string[]; suggestions: unknown[] } = { skills: [], suggestions: [] };

    if (resumeId) {
      base = await asUser(c, (q) => resumeSuggestions(q, userId, resumeId, 5));
      const ranked = await asUser(c, (q) => postingsForResume(q, userId, resumeId, 100, { home: home?.code ?? null, abroad: false })).catch(() => []);
      const strong = (x: PostingDto) => (x.fit ?? 0) >= 50;
      const local = ranked.filter((x) => strong(x) && x.eligibility?.eligible !== false).length;
      const abroadStrong = ranked.filter((x) => strong(x) && x.eligibility?.eligible === false).length;
      actions.push({
        key: "best",
        label: local ? `Best matches for my resume · ${local} strong` : "Best matches for my resume",
        query: "Jobs that match my resume",
        kind: "search",
        tone: "primary",
      });
      // Weak at home but strong elsewhere: offer the wider net explicitly.
      if (home && abroadStrong > 0 && local < 5)
        actions.push({
          key: "abroad",
          label: `Strong matches outside ${where} · ${abroadStrong}`,
          query: "Jobs that match my resume, I'm open to relocate",
          kind: "search",
          tone: "abroad",
          hint: `Few strong matches you can take from ${where}; these would need relocation`,
        });
      const top = base.skills[0];
      if (home) actions.push({ key: "remote", label: `Remote · open to ${where}`, query: `remote ${top ?? "software"} jobs`, kind: "search", tone: "remote" });
      if (local < 3)
        actions.push({
          key: "improve",
          label: "How can I get better matches?",
          query: "What skills should I learn or highlight to get better job matches?",
          kind: "search",
          tone: "improve",
        });
    } else {
      actions.push({ key: "upload", label: "Add my resume for personal matches", query: "", kind: "upload", tone: "primary" });
      if (home) {
        actions.push({ key: "home", label: `Software jobs in ${where}`, query: `software developer jobs in ${where}`, kind: "search" });
        actions.push({ key: "remote", label: `Remote · open to ${where}`, query: "remote software developer jobs", kind: "search", tone: "remote" });
      } else actions.push({ key: "remote", label: "Remote developer jobs", query: "remote developer jobs", kind: "search", tone: "remote" });
    }

    // Their own recent searches, from saved chats (newest first, distinct).
    const recent = await asUser(c, (q) => q.query<{ title: string }>("select title from public.chats where user_id = $1 order by updated_at desc limit 8", [userId]));
    const seen = new Set(actions.map((a) => a.query.toLowerCase()));
    for (const r of recent) {
      const t = r.title.replace(/…$/, "").trim();
      if (!t || t.length < 4 || seen.has(t.toLowerCase()) || /^(hi|hello|hey|help)\b/i.test(t)) continue;
      seen.add(t.toLowerCase());
      actions.push({ key: `recent:${t}`, label: t, query: t, kind: "search", tone: "recent" });
      if (actions.filter((a) => a.tone === "recent").length >= 2) break;
    }
    return c.json({ ...base, actions, home });
  });

  app.get("/v1/postings/:id", async (c) => {
    const id = c.req.param("id");
    if (!/^[0-9a-f-]{36}$/i.test(id) && !/^HL-[A-Z0-9]{7}$/i.test(id)) throw new AppError("BAD_REQUEST", "Use a posting UUID or a Job ID like HL-ABC1234");
    return c.json({ posting: await getPosting(deps.db, id) });
  });

  app.post("/v1/postings/for-resume", async (c) => {
    const body = parse(PostingsForResumeInput, await jsonBody(c.req));
    const home = await resolveHome(c);
    const abroad = Boolean(body.includeAbroad);
    const postings = await asUser(c, (q) => postingsForResume(q, p(c).userId, body.resumeId, body.limit, { home: home?.code ?? null, abroad }));
    return c.json({ postings, home, abroad });
  });

  /** Posting → user's JD document → ingest job → match job (worker runs them in order). */
  app.post("/v1/postings/:id/match", async (c) => {
    writable(c);
    await llmLimit(c);
    const { id } = parse(IdParam, c.req.param());
    const { resumeId } = parse(MatchPostingInput, await jsonBody(c.req));
    const userId = p(c).userId;
    const [resume] = await asUser(c, (q) => q.query<{ status: string }>("select status from public.documents where id = $1 and user_id = $2 and kind = 'resume'", [resumeId, userId]));
    if (!resume) throw new AppError("NOT_FOUND", "Resume not found");
    const { jdId } = await postingToJd(deps, userId, id);
    const job = await asUser(c, async (q) => {
      const { job } = await enqueue(q, {
        userId,
        type: "match",
        payload: { resumeId, jdId },
        idempotencyKey: `match:${userId}:${resumeId}:${jdId}:${MATCH_PROMPT_VERSION}`,
        maxAttempts: deps.env.JOB_MAX_ATTEMPTS,
      });
      if (job.status === "failed" || job.status === "dead") {
        const [again] = await q.query<JobRow>("update public.jobs set status = 'queued', attempts = 0, run_at = now(), last_error = null, updated_at = now() where id = $1 returning *", [job.id]);
        return again!;
      }
      return job;
    });
    deps.kickWorker();
    return c.json({ job: toJob(job), jdId }, 202);
  });

  // ---------- tracker ----------
  app.get("/v1/applications", async (c) => {
    const rows = await asUser(c, (q) =>
      q.query(`${APP_SELECT} where a.user_id = $1 and (a.status <> 'preparing' or a.queued_at is not null or a.kit is not null) order by coalesce(a.applied_at, a.queued_at, a.created_at) desc limit 200`, [p(c).userId]),
    );
    return c.json({ applications: rows.map(toApp) });
  });

  const loadApp = async (c: C, id: string) => {
    const [row] = await asUser(c, (q) => q.query(`${APP_SELECT} where a.id = $1 and a.user_id = $2`, [id, p(c).userId]));
    if (!row) throw new AppError("NOT_FOUND", "Application not found");
    return row;
  };
  app.get("/v1/applications/:id", async (c) => {
    const { id } = parse(IdParam, c.req.param());
    return c.json({ application: toApp(await loadApp(c, id)) });
  });

  // ---------- referrals ----------
  // Each user has one code to share. A new user can enter one code at sign-up; it can't be changed later.
  const REFERRAL_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
  async function referralCode(userId: string): Promise<string> {
    const [have] = await deps.db.query<{ code: string }>("select code from public.referral_codes where user_id = $1", [userId]);
    if (have) return have.code;
    for (let i = 0; i < 5; i++) {
      const code = `HLR-${Array.from({ length: 6 }, () => REFERRAL_ALPHABET[randomInt(REFERRAL_ALPHABET.length)]).join("")}`;
      const [row] = await deps.db.query<{ code: string }>(
        "insert into public.referral_codes (user_id, code) values ($1, $2) on conflict do nothing returning code",
        [userId, code],
      );
      if (row) return row.code;
      const [raced] = await deps.db.query<{ code: string }>("select code from public.referral_codes where user_id = $1", [userId]);
      if (raced) return raced.code;
    }
    throw new AppError("INTERNAL", "Couldn't create a referral code. Try again.");
  }

  app.get("/v1/referrals/me", async (c) => {
    const userId = p(c).userId;
    const code = await referralCode(userId);
    const [{ n } = { n: 0 }] = await deps.db.query<{ n: number }>("select count(*)::int as n from public.referrals where referrer_user_id = $1", [userId]);
    const [by] = await deps.db.query<{ code: string }>("select code from public.referrals where referred_user_id = $1", [userId]);
    const [earn = { conv: 0, pending: 0, paid: 0 }] = await deps.db.query<{ conv: number; pending: number; paid: number }>(
      `select count(*)::int as conv, coalesce(sum(amount) filter (where status = 'pending'), 0)::int as pending,
              coalesce(sum(amount) filter (where status = 'paid'), 0)::int as paid
         from public.referral_earnings where referrer_user_id = $1`,
      [userId],
    );
    const out: ReferralMeDto = {
      code,
      referred: Number(n),
      paidConversions: earn.conv,
      referredBy: by?.code ?? null,
      earnings: { pending: earn.pending, paid: earn.paid, currency: "INR" },
      rules: { sharePct: 10, minPayoutInr: deps.env.REFERRAL_MIN_PAYOUT_INR, paidPlansLive: deps.env.PAYWALL, firstPaymentOnly: true },
    };
    return c.json(out);
  });

  app.post("/v1/referrals/claim", async (c) => {
    writable(c);
    const userId = p(c).userId;
    const raw = parse(ClaimReferralInput, await jsonBody(c.req)).code;
    const code = normalizeReferralCode(raw);
    if (!code) throw new AppError("BAD_REQUEST", "That doesn't look like a referral code. Codes look like HLR-7K2QM9.");
    const [owner] = await deps.db.query<{ user_id: string }>("select user_id from public.referral_codes where code = $1", [code]);
    if (!owner) throw new AppError("NOT_FOUND", `Referral code ${code} wasn't found.`);
    if (owner.user_id === userId) throw new AppError("BAD_REQUEST", "You can't use your own referral code.");
    const [existing] = await deps.db.query<{ code: string }>("select code from public.referrals where referred_user_id = $1", [userId]);
    if (existing) {
      if (existing.code === code) return c.json({ referredBy: code });
      throw new AppError("CONFLICT", "Your account already has a referrer.");
    }
    // Only at sign-up: an account that's been in use for more than a week can't add a referrer.
    const [old] = await deps.db.query<{ id: string }>(
      `select id::text from public.documents where user_id = $1 and created_at < now() - interval '7 days'
       union all select id::text from public.chats where user_id = $1 and created_at < now() - interval '7 days' limit 1`,
      [userId],
    );
    if (old) throw new AppError("CONFLICT", "Referral codes can only be added when you sign up.");
    await deps.db.query("insert into public.referrals (referred_user_id, referrer_user_id, code) values ($1, $2, $3) on conflict do nothing", [userId, owner.user_id, code]);
    return c.json({ referredBy: code }, 201);
  });

  /** Where this account came from (e.g. Vic's WhatsApp link). Set once, only for new accounts. */
  app.post("/v1/me/source", async (c) => {
    writable(c);
    const body = (await jsonBody(c.req).catch(() => ({}))) as { source?: string };
    const source = String(body?.source ?? "").toLowerCase();
    if (!/^[a-z0-9-]{2,24}$/.test(source)) throw new AppError("BAD_REQUEST", "Unknown source");
    const userId = p(c).userId;
    const [old] = await deps.db.query<{ id: string }>(
      `select id::text from public.documents where user_id = $1 and created_at < now() - interval '7 days'
       union all select id::text from public.chats where user_id = $1 and created_at < now() - interval '7 days' limit 1`,
      [userId],
    );
    if (old) return c.json({ source: null });
    await deps.db.query("insert into public.signup_sources (user_id, source) values ($1, $2) on conflict (user_id) do nothing", [userId, source]);
    const [r] = await deps.db.query<{ source: string }>("select source from public.signup_sources where user_id = $1", [userId]);
    return c.json({ source: r?.source ?? null });
  });

  // Public: lets the sign-up form say whether a code is real before the account exists. Says nothing else.
  app.get("/public/referral/:code", async (c) => {
    const code = normalizeReferralCode(c.req.param("code"));
    if (!code) return c.json({ valid: false });
    const [row] = await deps.db.query("select 1 from public.referral_codes where code = $1", [code]);
    return c.json({ valid: Boolean(row), code });
  });

  // ---------- Apply with AI ----------
  // Hirelens AI writes a job-specific prompt; the user runs it in their own Claude/ChatGPT. Their AI tailors the
  // resume and returns a one-time code; pasting the code back links the application to the tracker.
  const publicBase = (c: C) => {
    if (deps.env.PUBLIC_API_URL) return deps.env.PUBLIC_API_URL.replace(/\/$/, "");
    const url = new URL(c.req.url);
    const proto = c.req.header("x-forwarded-proto")?.split(",")[0]?.trim() || url.protocol.replace(":", "");
    const host = c.req.header("x-forwarded-host")?.split(",")[0]?.trim() || c.req.header("host") || url.host;
    return `${proto}://${host}`;
  };

  app.post("/v1/apply-ai/start", async (c) => {
    writable(c);
    const body = parse(StartApplyAiInput, await jsonBody(c.req));
    const userId = p(c).userId;
    const posting = await getPosting(deps.db, body.postingId);
    const [resume] = await asUser(c, (q) =>
      q.query<{ id: string; title: string; status: string; raw_text: string | null }>(
        "select id, title, status, raw_text from public.documents where id = $1 and user_id = $2 and kind = 'resume'",
        [body.resumeId, userId],
      ),
    );
    if (!resume) throw new AppError("NOT_FOUND", "Resume not found");
    if (resume.status !== "ready" || !resume.raw_text) throw new AppError("CONFLICT", "Your resume is still processing — try again in a few seconds");
    const { jdId } = await postingToJd(deps, userId, posting.id);
    const expires = new Date(Date.now() + SHARE_TTL_DAYS * 86_400_000);
    const row = await asUser(c, async (q) => {
      // One Apply-with-AI record per job and resume: starting again reuses its code, with a fresh link.
      const [existing] = await q.query<{ id: string }>(
        "select id from public.applications where user_id = $1 and posting_id = $2 and resume_id = $3 and via = 'ai' order by created_at desc limit 1",
        [userId, posting.id, resume.id],
      );
      if (!existing) {
        const [{ n } = { n: 0 }] = await q.query<{ n: number }>(
          "select count(*)::int as n from public.applications where user_id = $1 and via = 'ai' and created_at > now() - interval '24 hours'",
          [userId],
        );
        if (n >= deps.env.APPLY_AI_DAILY_LIMIT)
          throw new AppError("RATE_LIMITED", `You've started Apply with AI for ${n} jobs in the last 24 hours. Try again tomorrow.`, { retryAfterSeconds: 3600 });
      }
      if (existing) {
        const [r] = await q.query(
          `update public.applications set ai_provider = $2, ai_device = $3, share_token = $4, share_expires_at = $5, updated_at = now()
            where id = $1 returning *`,
          [existing.id, body.provider, body.device, newShareToken(), expires],
        );
        return r!;
      }
      const [r] = await q.query(
        `insert into public.applications (user_id, jd_id, posting_id, resume_id, company, role, status, via, ai_provider, ai_device, ai_code, share_token, share_expires_at)
         values ($1,$2,$3,$4,$5,$6,'preparing','ai',$7,$8,$9,$10,$11) returning *`,
        [userId, jdId, posting.id, resume.id, posting.company.slice(0, 120) || "Unknown company", posting.title.slice(0, 120) || "Untitled role", body.provider, body.device, newApplyCode(), newShareToken(), expires],
      );
      return r!;
    });
    const [rep] = await asUser(c, (q) =>
      q.query<{ report: MatchReport }>(
        "select report from public.match_reports where user_id = $1 and resume_id = $2 and jd_id = $3 order by created_at desc limit 1",
        [userId, resume.id, jdId],
      ),
    );
    const code = String(row.ai_code);
    const prompt = buildApplyPrompt({
      provider: body.provider,
      device: body.device,
      code,
      job: { title: posting.title, company: posting.company, location: posting.location, remote: posting.remote, jobCode: posting.jobCode, url: posting.url, description: posting.description },
      resume: { title: resume.title, text: resume.raw_text, shareUrl: `${publicBase(c)}/share/resume/${String(row.share_token)}`, expires },
      report: rep?.report ?? null,
    });
    const app = toApp(await loadApp(c, String(row.id)));
    const out: StartApplyAiDto = { application: app, code, prompt, openUrl: PROVIDERS[body.provider].openUrl, appUrl: PROVIDERS[body.provider].appUrl };
    return c.json(out, 201);
  });

  app.post("/v1/apply-ai/confirm", async (c) => {
    writable(c);
    const body = parse(ConfirmApplyAiInput, await jsonBody(c.req));
    const userId = p(c).userId;
    const { code, estimate } = parseConfirmation(body.text);
    if (!code) throw new AppError("BAD_REQUEST", "No Hirelens AI code found. Copy the whole block that starts “Hirelens AI application link” and paste it here.");
    const [row] = await asUser(c, (q) => q.query<{ id: string; status: string }>("select id, status from public.applications where user_id = $1 and ai_code = $2", [userId, code]));
    if (!row) throw new AppError("NOT_FOUND", "That code doesn't match any of your Apply with AI jobs. Check it was copied in full.");
    if (body.applicationId && body.applicationId !== row.id)
      throw new AppError("CONFLICT", "That code belongs to a different job. Paste the code from the chat for this job.");
    await asUser(c, (q) =>
      q.query(
        `update public.applications
            set status = case when status in ('preparing', 'analysed') then 'applied' else status end,
                applied_at = coalesce(applied_at, now()), ai_estimate = coalesce($3, ai_estimate), updated_at = now()
          where id = $1 and user_id = $2`,
        [row.id, userId, estimate],
      ),
    );
    return c.json({ application: toApp(await loadApp(c, row.id)) });
  });

  // Hirelens AI's own check of the tailored resume: same matcher, same job, so the two scores compare fairly.
  /** Save a tailored resume for an application and have Hirelens AI score it (and the original) against the job. */
  async function rescoreTailored(c: C, id: string, text: string) {
    const userId = p(c).userId;
    const appRow = await loadApp(c, id);
    if (!appRow.posting_id || !appRow.resume_id) throw new AppError("CONFLICT", "Only Apply with AI jobs can be re-scored");
    await assertDocQuota(userId, false);
    const { jdId } = await postingToJd(deps, userId, String(appRow.posting_id));
    const docId = randomUUID();
    await asUser(c, async (q) => {
      await q.query(
        `insert into public.documents (id, user_id, kind, title, source, raw_text, content_hash, posting_id)
         values ($1,$2,'resume',$3,'tailored',$4,$5,$6)`,
        [docId, userId, `Tailored · ${String(appRow.role)} · ${String(appRow.company)}`.slice(0, 200), text, sha256(`tailored:${id}:${text}`), appRow.posting_id],
      );
      await q.query("update public.applications set tailored_doc_id = $2, tailored_score = null, tailored_report_id = null, updated_at = now() where id = $1", [id, docId]);
      await enqueue(q, { userId, type: "ingest", payload: { documentId: docId }, idempotencyKey: `ingest:${docId}`, maxAttempts: deps.env.JOB_MAX_ATTEMPTS });
      // The match waits for both documents to finish processing (NotReadyError), then scores.
      for (const resumeId of [docId, String(appRow.resume_id)]) await ensureMatch(q, userId, resumeId, jdId);
    });
    deps.kickWorker();
  }

  /** Queue a match of this resume against this job. One that failed earlier is given a fresh start, so a score never stays blank. */
  async function ensureMatch(q: Queryable, userId: string, resumeId: string, jdId: string) {
    const { job, created } = await enqueue(q, {
      userId,
      type: "match",
      payload: { resumeId, jdId },
      idempotencyKey: `match:${userId}:${resumeId}:${jdId}:${MATCH_PROMPT_VERSION}`,
      maxAttempts: deps.env.JOB_MAX_ATTEMPTS,
    });
    if (!created && (job.status === "failed" || job.status === "dead")) {
      await q.query(
        `update public.jobs set status = 'queued', attempts = 0, run_at = now(), created_at = now(), last_error = null,
                locked_at = null, locked_by = null, updated_at = now() where id = $1`,
        [job.id],
      );
    }
  }

  // Score again: when a score failed (AI busy, a timeout), the user can ask for it once more.
  app.post("/v1/applications/:id/rescore", async (c) => {
    writable(c);
    await llmLimit(c);
    const { id } = parse(IdParam, c.req.param());
    const userId = p(c).userId;
    const appRow = await loadApp(c, id);
    if (!appRow.posting_id || !appRow.resume_id) throw new AppError("CONFLICT", "Only Apply with AI jobs can be scored here");
    const { jdId } = await postingToJd(deps, userId, String(appRow.posting_id));
    const ids = [String(appRow.resume_id), ...(appRow.tailored_doc_id ? [String(appRow.tailored_doc_id)] : [])];
    await asUser(c, async (q) => {
      for (const resumeId of ids) await ensureMatch(q, userId, resumeId, jdId);
    });
    deps.kickWorker();
    return c.json({ application: toApp(await loadApp(c, id)) }, 202);
  });

  app.post("/v1/applications/:id/tailored", async (c) => {
    writable(c);
    await llmLimit(c);
    const { id } = parse(IdParam, c.req.param());
    const { text } = parse(TailoredResumeInput, await jsonBody(c.req));
    await rescoreTailored(c, id, text);
    return c.json({ application: toApp(await loadApp(c, id)) }, 202);
  });

  /** How the user's uploaded resume looks; read once from the file (resumes uploaded before this existed get it here). */
  const resumeStyleFor = async (c: C, resumeId: string | null | undefined): Promise<ResumeStyle | null> => {
    if (!resumeId) return null;
    const [doc] = await asUser(c, (q) =>
      q.query<{ style: ResumeStyle | null; storage_path: string | null; mime_type: string | null; source: string }>(
        "select style, storage_path, mime_type, source from public.documents where id = $1 and user_id = $2",
        [resumeId, p(c).userId],
      ),
    );
    if (!doc) return null;
    if (doc.style) return doc.style;
    if (doc.source !== "upload" || !doc.storage_path || !doc.mime_type) return null;
    const bytes = await deps.storage.get(doc.storage_path).catch(() => null);
    const style = bytes ? await extractResumeStyle(bytes, doc.mime_type) : null;
    if (style) await asUser(c, (q) => q.query("update public.documents set style = $2 where id = $1", [resumeId, JSON.stringify(style)]));
    return style;
  };

  // ---------- native Apply with AI: Hirelens AI writes the kit; the user's Claude can apply via the connector ----------
  app.post("/v1/apply-ai/kit", async (c) => {
    writable(c);
    const body = parse(KitInput, await jsonBody(c.req));
    const userId = p(c).userId;
    const posting = await getPosting(deps.db, body.postingId);
    const [resume] = await asUser(c, (q) =>
      q.query<{ id: string; title: string; status: string; raw_text: string | null }>(
        "select id, title, status, raw_text from public.documents where id = $1 and user_id = $2 and kind = 'resume'",
        [body.resumeId, userId],
      ),
    );
    if (!resume) throw new AppError("NOT_FOUND", "Resume not found");
    if (resume.status !== "ready" || !resume.raw_text) throw new AppError("CONFLICT", "Your resume is still processing — try again in a few seconds");
    const { jdId } = await postingToJd(deps, userId, posting.id);
    const row = await asUser(c, async (q) => {
      const [existing] = await q.query<Record<string, unknown>>(
        "select * from public.applications where user_id = $1 and posting_id = $2 and resume_id = $3 and via = 'ai' order by created_at desc limit 1",
        [userId, posting.id, resume.id],
      );
      if (existing) return existing;
      await requireKitAllowance(deps, q, userId, p(c).isAdmin); // free kits used up and no pass → PAYMENT_REQUIRED
      const [{ n } = { n: 0 }] = await q.query<{ n: number }>(
        "select count(*)::int as n from public.applications where user_id = $1 and via = 'ai' and created_at > now() - interval '24 hours'",
        [userId],
      );
      if (n >= deps.env.APPLY_AI_DAILY_LIMIT)
        throw new AppError("RATE_LIMITED", `You've used Apply with AI for ${n} jobs in the last 24 hours. Try again tomorrow.`, { retryAfterSeconds: 3600 });
      const [r] = await q.query<Record<string, unknown>>(
        `insert into public.applications (user_id, jd_id, posting_id, resume_id, company, role, status, via)
         values ($1,$2,$3,$4,$5,$6,'preparing','ai') returning *`,
        [userId, jdId, posting.id, resume.id, posting.company.slice(0, 120) || "Unknown company", posting.title.slice(0, 120) || "Untitled role"],
      );
      return r!;
    });
    const id = String(row.id);
    const ALL: KitProgressDto = { done: [...KIT_STEPS], next: null };
    const style = await resumeStyleFor(c, resume.id).catch(() => null);
    if (row.kit && !body.refresh) return c.json({ application: toApp(await loadApp(c, id)), kit: { ...(row.kit as KitDto), style }, progress: ALL });

    // Prepared in steps; each finished step is saved, so a failure or a lost connection resumes where it stopped.
    type Parts = { resume?: KitResumePart & { model: string }; note?: KitNotePart & { model: string } };
    let parts = (body.refresh ? {} : ((row.kit_parts as Parts | null) ?? {})) as Parts;
    if (body.refresh) await asUser(c, (q) => q.query("update public.applications set kit = null, kit_parts = '{}', updated_at = now() where id = $1", [id]));
    const save = (next: Parts) =>
      asUser(c, (q) => q.query("update public.applications set kit_parts = $2, updated_at = now() where id = $1", [id, JSON.stringify(next)])).then(() => (parts = next));
    const progress = (): KitProgressDto => {
      const done: KitStep[] = ["job", ...(parts.resume ? (["resume"] as const) : []), ...(parts.note ? (["note"] as const) : [])];
      return { done, next: KIT_STEPS.find((s) => !done.includes(s)) ?? null };
    };
    const [rep] = await asUser(c, (q) =>
      q.query<{ report: MatchReport }>("select report from public.match_reports where user_id = $1 and resume_id = $2 and jd_id = $3 order by created_at desc limit 1", [userId, resume.id, jdId]),
    );
    const headings = (style?.headings ?? []).map((h) => h.replace(/[^\p{L}\p{N} &/,.+-]/gu, "").slice(0, 45)).filter(Boolean);
    const details = await loadApplyDetails(c).catch(() => ({}));
    const extras = await asUser(c, (q) =>
      q.query<{ section: string; text: string; source: string }>(
        "select section, text, source from public.profile_extras where user_id = $1 and status = 'accepted' order by created_at",
        [userId],
      ),
    );
    const resumeText = resume.raw_text + extrasBlock(extras);
    const args = { resume: resumeText, title: posting.title, company: posting.company, description: posting.description, report: rep?.report ?? null, headings, details };
    const ctx = callCtx(p(c), c.get("requestId"));

    if (!parts.resume) {
      await llmLimit(c); // counted per AI call, so resuming a step costs one call, not a whole kit
      await save({ ...parts, resume: await writeKitResume(deps, ctx, args) });
      if (body.step) return c.json({ application: toApp(await loadApp(c, id)), progress: progress() }, 202);
    }
    if (!parts.note) {
      await llmLimit(c);
      await save({ ...parts, note: await writeKitNote(deps, ctx, args, parts.resume!.resume) });
      if (body.step) return c.json({ application: toApp(await loadApp(c, id)), progress: progress() }, 202);
    }
    // Last step: put the kit together, then Hirelens AI scores the tailored resume (and the original, if not scored yet).
    const kit = assembleKit(resumeText, parts.resume!, parts.note!);
    await asUser(c, (q) => q.query("update public.applications set kit = $2, kit_model = $3, updated_at = now() where id = $1", [id, JSON.stringify(kit), kit.model]));
    await rescoreTailored(c, id, kit.resume).catch((e: Error) => c.get("log").warn({ err: e.message }, "kit_rescore_failed"));
    return c.json({ application: toApp(await loadApp(c, id)), kit: { ...kit, style }, progress: ALL }, 201);
  });

  app.get("/v1/applications/:id/kit", async (c) => {
    const { id } = parse(IdParam, c.req.param());
    const row = await loadApp(c, id);
    if (!row.kit) throw new AppError("NOT_FOUND", "No application kit yet");
    const style = await resumeStyleFor(c, row.resume_id as string | null).catch(() => null);
    return c.json({ application: toApp(row), kit: { ...(row.kit as KitDto), style } });
  });

  // Hand a prepared application to the user's own Claude (it reads the queue through the Hirelens AI connector).
  app.post("/v1/applications/:id/queue", async (c) => {
    writable(c);
    const { id } = parse(IdParam, c.req.param());
    const row = await loadApp(c, id);
    if (!row.kit) throw new AppError("CONFLICT", "Prepare the application first");
    const body = (await jsonBody(c.req).catch(() => ({}))) as { provider?: string };
    const provider = body?.provider === "openai" ? "openai" : "anthropic";
    await asUser(c, (q) =>
      q.query("update public.applications set queued_at = coalesce(queued_at, now()), ai_provider = $3, updated_at = now() where id = $1 and user_id = $2", [id, p(c).userId, provider]),
    );
    return c.json({ application: toApp(await loadApp(c, id)) });
  });
  app.delete("/v1/applications/:id/queue", async (c) => {
    writable(c);
    const { id } = parse(IdParam, c.req.param());
    await asUser(c, (q) => q.query("update public.applications set queued_at = null, updated_at = now() where id = $1 and user_id = $2", [id, p(c).userId]));
    return c.json({ application: toApp(await loadApp(c, id)) });
  });

  /** "Did you apply?" → yes. Also used by the connector when Claude finishes an application. */
  async function markApplied(q: Queryable, userId: string, id: string, provider?: "anthropic" | "openai") {
    const [r] = await q.query<{ id: string }>(
      `update public.applications
          set status = case when status in ('preparing', 'analysed') then 'applied' else status end,
              applied_at = coalesce(applied_at, now()), queued_at = null,
              ai_provider = coalesce($3, ai_provider), updated_at = now()
        where id = $1 and user_id = $2 returning id`,
      [id, userId, provider ?? null],
    );
    if (!r) throw new AppError("NOT_FOUND", "Application not found");
  }
  // ---------- Apply now (Android app): straight to the employer's form with the person's own resume, no kit ----------
  // What the app's apply browser needs: the resume file to attach and its text (for name, email, phone, links).
  app.get("/v1/postings/:id/direct-apply", async (c) => {
    const { id } = parse(IdParam, c.req.param());
    const resumeId = parse(IdParam, { id: c.req.query("resumeId") }).id;
    const [posting] = await deps.db.query<{ url: string | null; title: string; company: string }>("select url, title, company from public.postings where id = $1", [id]);
    if (!posting?.url) throw new AppError("NOT_FOUND", "This job has no application link");
    const [doc] = await asUser(c, (q) =>
      q.query<{ title: string; storage_path: string | null; mime_type: string | null; raw_text: string | null }>(
        "select title, storage_path, mime_type, raw_text from public.documents where id = $1 and user_id = $2 and kind = 'resume' and status = 'ready'",
        [resumeId, p(c).userId],
      ),
    );
    if (!doc?.raw_text) throw new AppError("CONFLICT", "Your resume is still being read. Try again in a few seconds.");
    const base = doc.title.replace(/[^\w .-]+/g, " ").trim().slice(0, 80) || "Resume";
    const file = doc.storage_path
      ? await deps.storage
          .get(doc.storage_path)
          .then((b) => ({ name: `${base}.${doc.mime_type === "application/pdf" ? "pdf" : "docx"}`, mimeType: doc.mime_type ?? "application/pdf", base64: Buffer.from(b).toString("base64") }))
          .catch(() => null)
      : null;
    return c.json({ url: applyFormUrl(posting.url), title: posting.title, company: posting.company, text: doc.raw_text, resume: file });
  });
  // "I submitted it" from Apply now: the job goes into the tracker as applied (once per job).
  app.post("/v1/postings/:id/applied", async (c) => {
    writable(c);
    const { id } = parse(IdParam, c.req.param());
    const userId = p(c).userId;
    const [posting] = await deps.db.query<{ title: string; company: string }>("select title, company from public.postings where id = $1", [id]);
    if (!posting) throw new AppError("NOT_FOUND", "Job not found");
    const row = await asUser(c, async (q) => {
      const [existing] = await q.query<{ id: string }>("select id from public.applications where user_id = $1 and posting_id = $2 order by created_at desc limit 1", [userId, id]);
      if (existing) {
        await markApplied(q, userId, String(existing.id));
        return existing;
      }
      const [created] = await q.query<{ id: string }>(
        `insert into public.applications (user_id, posting_id, company, role, status, via, applied_at)
         values ($1, $2, $3, $4, 'applied', 'manual', now()) returning id`,
        [userId, id, posting.company.slice(0, 120) || "Company", posting.title.slice(0, 120) || "Role"],
      );
      return created!;
    });
    return c.json({ application: toApp(await loadApp(c, String(row.id))) }, 201);
  });

  // The resume to attach for an application, as a file: the original upload, or the tailored one as a PDF in the
  // user's own resume layout. Used by the Android app's apply browser and for PDF downloads.
  app.get("/v1/applications/:id/resume-file", async (c) => {
    const { id } = parse(IdParam, c.req.param());
    const row = await loadApp(c, id);
    const kit = row.kit as KitDto | null;
    if (!kit) throw new AppError("CONFLICT", "Prepare the application first");
    const which = c.req.query("which");
    const useOriginal = which === "original" || (which !== "tailored" && originalScoresHigher(toApp(row)));
    const [doc] = await asUser(c, (q) =>
      q.query<{ title: string; storage_path: string | null; mime_type: string | null }>("select title, storage_path, mime_type from public.documents where id = $1 and user_id = $2", [
        row.resume_id,
        p(c).userId,
      ]),
    );
    const base = (s: string) => s.replace(/[^\w .-]+/g, " ").trim().slice(0, 80) || "Resume";
    if (useOriginal && doc?.storage_path) {
      const bytes = await deps.storage.get(doc.storage_path);
      const pdf = doc.mime_type === "application/pdf";
      return c.json({ which: "original", name: `${base(doc.title)}.${pdf ? "pdf" : "docx"}`, mimeType: doc.mime_type ?? "application/pdf", base64: Buffer.from(bytes).toString("base64") });
    }
    if (!deps.env.LIVE_URL || !deps.env.LIVE_SECRET) throw new AppError("UPSTREAM_ERROR", "PDF making isn't available right now");
    const title = `${(row.role as string) ?? "Resume"} ${(row.company as string) ?? ""}`;
    const file = tailoredResumeFile(kit.resume, title, await resumeStyleFor(c, row.resume_id as string).catch(() => null));
    const pdf = await renderPdf(deps.env.LIVE_URL, deps.env.LIVE_SECRET, file.kind === "html" ? file.html : "").catch(() => {
      throw new AppError("UPSTREAM_ERROR", "Couldn't make the PDF right now. Try again in a minute.");
    });
    return c.json({ which: "tailored", name: file.name, mimeType: "application/pdf", base64: Buffer.from(pdf).toString("base64") });
  });

  // Live Apply: open the employer's form in Hirelens AI's cloud browser, filled in, streamed to the user's screen.
  app.post("/v1/applications/:id/live", async (c) => {
    writable(c);
    const { id } = parse(IdParam, c.req.param());
    if (!deps.env.LIVE_URL || !deps.env.LIVE_SECRET) throw new AppError("UPSTREAM_ERROR", "Live Apply isn't available yet");
    await hitRateLimit(deps.db, p(c).subject, "live", 4);
    const body = (await jsonBody(c.req).catch(() => ({}))) as { viewport?: { width?: number; height?: number; mobile?: boolean }; resume?: string };
    const row = await loadApp(c, id);
    const kit = row.kit as KitDto | null;
    const jobUrl = row.job_url as string | null;
    if (!kit || !jobUrl) throw new AppError("CONFLICT", "Prepare the application first");
    const [doc] = await asUser(c, (q) =>
      q.query<{ title: string; raw_text: string | null; storage_path: string | null; mime_type: string | null }>(
        "select title, raw_text, storage_path, mime_type from public.documents where id = $1 and user_id = $2",
        [row.resume_id, p(c).userId],
      ),
    );
    const original = doc?.raw_text ?? "";
    // Same choice as "Apply myself": the original when Hirelens AI scored it higher, else the tailored one.
    const useOriginal = body.resume === "original" || (body.resume !== "tailored" && originalScoresHigher(toApp(row)));
    let resume: LiveRequest["resume"];
    if (useOriginal && doc?.storage_path) {
      const bytes = await deps.storage.get(doc.storage_path).catch(() => null);
      if (bytes) resume = { kind: "file", name: `${doc.title.replace(/[^\w .-]+/g, " ").trim().slice(0, 80) || "Resume"}.${doc.mime_type === "application/pdf" ? "pdf" : "docx"}`, mimeType: doc.mime_type ?? "application/pdf", base64: Buffer.from(bytes).toString("base64") };
    }
    resume ??= tailoredResumeFile(useOriginal ? original : kit.resume, `${(row.role as string) ?? "Resume"} ${(row.company as string) ?? ""}`, await resumeStyleFor(c, row.resume_id as string).catch(() => null));
    const vw = Math.round(Math.min(1440, Math.max(320, Number(body.viewport?.width) || 390)));
    const vh = Math.round(Math.min(1200, Math.max(480, Number(body.viewport?.height) || 780)));
    try {
      const s = await openLiveSession(deps.env.LIVE_URL, deps.env.LIVE_SECRET, {
        url: jobUrl,
        viewport: { width: vw, height: vh, mobile: body.viewport?.mobile ?? vw < 768 },
        fill: { fields: contactFromResume(original, p(c).email) as Record<string, string>, coverNote: kit.coverNote, answers: kit.answers },
        resume,
      });
      const ws = deps.env.LIVE_URL.replace(/^http/, "ws").replace(/\/$/, "");
      const out: LiveSessionDto = { streamUrl: `${ws}/sessions/${s.id}/stream?token=${encodeURIComponent(s.token)}`, expiresAt: s.expiresAt, resume: useOriginal ? "original" : "tailored" };
      return c.json(out, 201);
    } catch (e) {
      if ((e as { code?: string }).code === "busy") throw new AppError("RATE_LIMITED", "Live Apply is busy right now. Try again in a few minutes.");
      c.get("log").warn({ err: (e as Error).message }, "live_session_failed");
      throw new AppError("UPSTREAM_ERROR", "Couldn't open the employer's site right now. Try again, or apply yourself.");
    }
  });

  app.post("/v1/applications/:id/applied", async (c) => {
    writable(c);
    const { id } = parse(IdParam, c.req.param());
    const body = (await jsonBody(c.req).catch(() => ({}))) as { provider?: string };
    const provider = body?.provider === "openai" || body?.provider === "anthropic" ? body.provider : undefined;
    await asUser(c, (q) => markApplied(q, p(c).userId, id, provider));
    return c.json({ application: toApp(await loadApp(c, id)) });
  });

  // The person tried to apply but couldn't (form broke, job closed, site blocked it). Kept in the tracker as "Couldn't apply".
  app.post("/v1/applications/:id/failed", async (c) => {
    writable(c);
    const { id } = parse(IdParam, c.req.param());
    const body = (await jsonBody(c.req).catch(() => ({}))) as { reason?: unknown };
    const reason = typeof body?.reason === "string" ? body.reason.trim().slice(0, 300) : "";
    const [row] = await asUser(c, (q) =>
      q.query(
        `update public.applications set status = 'failed', queued_at = coalesce(queued_at, now()),
                notes = case when $3 = '' then notes else trim(both from coalesce(notes || E'\n', '') || 'Couldn''t apply: ' || $3) end,
                updated_at = now()
          where id = $1 and user_id = $2 returning id`,
        [id, p(c).userId, reason],
      ),
    );
    if (!row) throw new AppError("NOT_FOUND", "Application not found");
    return c.json({ application: toApp(await loadApp(c, id)) });
  });

  // ---------- Hirelens AI connector (MCP) for the user's own Claude ----------
  const clientOf = (v: unknown): ConnectorClient => (v === "chatgpt" ? "chatgpt" : "claude");
  app.get("/v1/connector", async (c) => {
    const rows = await deps.db.query<{ client: string; created_at: Date; last_used_at: Date | null }>(
      "select client, created_at, last_used_at from public.connector_keys where user_id = $1",
      [p(c).userId],
    );
    const link = (client: ConnectorClient) => {
      const r = rows.find((x) => x.client === client);
      return { connected: Boolean(r), createdAt: r ? new Date(r.created_at).toISOString() : null, lastUsedAt: r?.last_used_at ? new Date(r.last_used_at).toISOString() : null };
    };
    const clients = Object.fromEntries(CONNECTOR_CLIENTS.map((k) => [k, link(k)])) as Record<ConnectorClient, ReturnType<typeof link>>;
    const out: ConnectorStatusDto = { ...clients.claude, clients };
    return c.json(out);
  });
  /** New connector link (replaces any old one). The token is shown once; only its hash is stored. */
  app.post("/v1/connector", async (c) => {
    writable(c);
    const body = (await jsonBody(c.req).catch(() => ({}))) as { client?: string };
    const client = clientOf(body?.client);
    const token = `hlc_${newShareToken()}`;
    await deps.db.query(
      `insert into public.connector_keys (user_id, client, token_hash) values ($1, $2, $3)
       on conflict (user_id, client) do update set token_hash = excluded.token_hash, created_at = now(), last_used_at = null`,
      [p(c).userId, client, sha256(token)],
    );
    return c.json({ url: `${publicBase(c)}/mcp/${token}` }, 201);
  });
  app.delete("/v1/connector", async (c) => {
    writable(c);
    const only = c.req.query("client");
    if (only) await deps.db.query("delete from public.connector_keys where user_id = $1 and client = $2", [p(c).userId, clientOf(only)]);
    else await deps.db.query("delete from public.connector_keys where user_id = $1", [p(c).userId]);
    return c.body(null, 204);
  });

  // ---------- details application forms keep asking for (city, notice period, pay, experience, work rights) ----------
  const loadApplyDetails = async (c: C): Promise<ApplyDetails> => {
    const [r] = await asUser(c, (q) => q.query<{ details: ApplyDetails }>("select details from public.apply_details where user_id = $1", [p(c).userId]));
    return r?.details ?? {};
  };
  app.get("/v1/apply-details", async (c) => c.json({ details: await loadApplyDetails(c) }));
  // Suggestions read from the latest resume (city, current company and title, experience, site), for the person to check.
  app.get("/v1/apply-details/suggested", async (c) => {
    const [r] = await asUser(c, (q) =>
      q.query<{ raw_text: string | null }>(
        "select raw_text from public.documents where user_id = $1 and kind = 'resume' and source <> 'tailored' and status = 'ready' order by created_at desc limit 1",
        [p(c).userId],
      ),
    );
    return c.json({ details: r?.raw_text ? suggestDetails(r.raw_text) : {} });
  });
  app.put("/v1/apply-details", async (c) => {
    writable(c);
    const details = parse(ApplyDetails, await c.req.json().catch(() => ({})));
    // Empty answers are dropped, so clearing a field removes it.
    const clean = Object.fromEntries(Object.entries(details).filter(([, v]) => typeof v === "string" && v.trim()));
    await asUser(c, (q) =>
      q.query(
        `insert into public.apply_details (user_id, details, updated_at) values ($1, $2, now())
         on conflict (user_id) do update set details = excluded.details, updated_at = now()`,
        [p(c).userId, JSON.stringify(clean)],
      ),
    );
    return c.json({ details: clean });
  });

  // ---------- Filling resume gaps from the person's own GitHub and LinkedIn ----------
  const latestResumeText = async (c: C) => {
    const [r] = await asUser(c, (q) =>
      q.query<{ raw_text: string | null }>(
        "select raw_text from public.documents where user_id = $1 and kind = 'resume' and source <> 'tailored' and status = 'ready' order by created_at desc limit 1",
        [p(c).userId],
      ),
    );
    if (!r?.raw_text) throw new AppError("CONFLICT", "Add your resume first, so Hirelens AI can see what's missing from it");
    return r.raw_text;
  };
  const listExtras = async (c: C) =>
    (
      await asUser(c, (q) =>
        q.query<{ id: string; source: ExtraSource; section: string; text: string; ref: string | null; status: ProfileExtraDto["status"] }>(
          "select id, source, section, text, ref, status from public.profile_extras where user_id = $1 and status <> 'rejected' order by status, created_at",
          [p(c).userId],
        ),
      )
    ).map((r) => ({ ...r, id: String(r.id) }) satisfies ProfileExtraDto);
  /** Ask for suggestions: replaces this source's open suggestions (accepted ones stay; rejected ones aren't offered again). */
  const suggestFrom = async (c: C, source: ExtraSource, text: string) => {
    await llmLimit(c);
    const resume = await latestResumeText(c);
    const userId = p(c).userId;
    const items = await suggestExtras(deps, callCtx(p(c), c.get("requestId")), source, text, resume);
    await asUser(c, async (q) => {
      await q.query("delete from public.profile_extras where user_id = $1 and source = $2 and status = 'suggested'", [userId, source]);
      const kept = await q.query<{ text: string }>("select lower(text) as text from public.profile_extras where user_id = $1 and source = $2", [userId, source]);
      const skip = new Set(kept.map((k) => k.text));
      for (const i of items.filter((i) => !skip.has(i.text.toLowerCase())))
        await q.query("insert into public.profile_extras (user_id, source, section, text, ref) values ($1,$2,$3,$4,$5)", [userId, source, i.section, i.text, i.ref]);
    });
    return c.json({ extras: await listExtras(c) });
  };
  app.get("/v1/profile/extras", async (c) => c.json({ extras: await listExtras(c) }));
  // GitHub: the browser reads the person's public repositories from GitHub and sends a summary.
  app.post("/v1/profile/extras/suggest", async (c) => {
    writable(c);
    const body = parse(SuggestExtrasInput, await c.req.json().catch(() => ({})));
    return suggestFrom(c, body.source, body.text);
  });
  // LinkedIn: the person uploads their profile PDF (LinkedIn → More → Save to PDF); only its text is used, the file isn't kept.
  app.post("/v1/profile/extras/linkedin", async (c) => {
    writable(c);
    const form = await c.req.parseBody();
    const file = form.file;
    if (!(file instanceof File)) throw new AppError("BAD_REQUEST", "Attach your LinkedIn profile PDF");
    if (file.size > 5 * 1024 * 1024) throw new AppError("PAYLOAD_TOO_LARGE", "That PDF is over 5 MB; a LinkedIn profile PDF is much smaller");
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (sniffMime(bytes) !== "application/pdf") throw new AppError("UNSUPPORTED_MEDIA", "Upload the PDF that LinkedIn makes (More → Save to PDF)");
    const text = (await extractText(bytes, "application/pdf")).trim();
    if (text.length < 40) throw new AppError("BAD_REQUEST", "Couldn't read text from that PDF");
    return suggestFrom(c, "linkedin", text.slice(0, 24_000));
  });
  app.patch("/v1/profile/extras/:id", async (c) => {
    writable(c);
    const { id } = parse(IdParam, c.req.param());
    const { status } = parse(ExtraStatusInput, await c.req.json().catch(() => ({})));
    const rows = await asUser(c, (q) => q.query("update public.profile_extras set status = $3 where id = $1 and user_id = $2 returning id", [id, p(c).userId, status]));
    if (!rows.length) throw new AppError("NOT_FOUND", "Not found");
    return c.json({ extras: await listExtras(c) });
  });
  // Disconnect a source: everything taken from it is deleted.
  app.delete("/v1/profile/extras", async (c) => {
    writable(c);
    const source = parse(SuggestExtrasInput.shape.source, c.req.query("source"));
    await asUser(c, (q) => q.query("delete from public.profile_extras where user_id = $1 and source = $2", [p(c).userId, source]));
    return c.json({ extras: await listExtras(c) });
  });

  // ---------- Hirelens AI browser extension ----------
  /** A key for this user's browser extension (replaces any old one). Shown once, handed to the extension directly. */
  app.post("/v1/extension/token", async (c) => {
    writable(c);
    const token = `hle_${newShareToken()}`;
    await deps.db.query(
      `insert into public.connector_keys (user_id, client, token_hash) values ($1, 'extension', $2)
       on conflict (user_id, client) do update set token_hash = excluded.token_hash, created_at = now(), last_used_at = null`,
      [p(c).userId, sha256(token)],
    );
    return c.json({ token }, 201);
  });
  app.get("/v1/extension/token", async (c) => {
    const [r] = await deps.db.query<{ created_at: Date; last_used_at: Date | null }>("select created_at, last_used_at from public.connector_keys where user_id = $1 and client = 'extension'", [p(c).userId]);
    return c.json({ connected: Boolean(r), createdAt: r ? new Date(r.created_at).toISOString() : null, lastUsedAt: r?.last_used_at ? new Date(r.last_used_at).toISOString() : null });
  });
  app.delete("/v1/extension/token", async (c) => {
    writable(c);
    await deps.db.query("delete from public.connector_keys where user_id = $1 and client = 'extension'", [p(c).userId]);
    return c.body(null, 204);
  });
  /** Prepared applications for the extension's list (newest first), with the job link to match the open tab. */
  app.get("/v1/ext/applications", async (c) => {
    const rows = await asUser(c, (q) =>
      q.query<{ id: string; role: string; company: string; url: string | null; status: string; updated_at: Date }>(
        `select a.id, a.role, a.company, po.url as url, a.status, a.updated_at from public.applications a
           left join public.postings po on po.id = a.posting_id
          where a.user_id = $1 and a.kit is not null order by a.updated_at desc limit 25`,
        [p(c).userId],
      ),
    );
    return c.json({ applications: rows.map((r) => ({ id: r.id, role: r.role, company: r.company, jobUrl: r.url, applied: r.status !== "preparing" && r.status !== "failed", status: r.status, updatedAt: new Date(r.updated_at).toISOString() })) });
  });

  registerMcp(app, deps, { markApplied });

  // Private, expiring resume link for the user's own AI (Apply with AI). The token is the only key.
  app.get("/share/resume/:token", async (c) => {
    const token = c.req.param("token");
    if (!/^[\w-]{20,64}$/.test(token)) throw new AppError("NOT_FOUND", "Link not found");
    const [doc] = await deps.db.query<{ title: string; storage_path: string | null; mime_type: string | null; raw_text: string | null }>(
      `select d.title, d.storage_path, d.mime_type, d.raw_text from public.applications a join public.documents d on d.id = a.resume_id
        where a.share_token = $1 and a.share_expires_at > now()`,
      [token],
    );
    if (!doc) throw new AppError("NOT_FOUND", "This resume link has expired. Start Apply with AI again in Hirelens AI for a new one.");
    const headers = { "cache-control": "private, no-store", "x-robots-tag": "noindex, nofollow", "referrer-policy": "no-referrer", "x-content-type-options": "nosniff" };
    const name = doc.title.replace(/[^\w .-]+/g, "_").slice(0, 120) || "resume";
    if (doc.storage_path) {
      try {
        const bytes = await deps.storage.get(doc.storage_path);
        const mime = doc.mime_type ?? "application/octet-stream";
        const ext = mime === "application/pdf" ? "pdf" : mime.includes("wordprocessingml") ? "docx" : "bin";
        return new Response(Buffer.from(bytes), { headers: { ...headers, "content-type": mime, "content-disposition": `inline; filename="${name}.${ext}"` } });
      } catch {
        // Fall through to the extracted text.
      }
    }
    return new Response(doc.raw_text ?? "", { headers: { ...headers, "content-type": "text/plain; charset=utf-8", "content-disposition": `inline; filename="${name}.txt"` } });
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
    return c.json({ application: toApp(await loadApp(c, id)) });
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
