import { randomUUID } from "node:crypto";
import type { Context, Hono } from "hono";
import { streamSSE } from "hono/streaming";
import {
  ChatInput,
  CreateApplicationInput,
  CreateJdInput,
  CreateMatchInput,
  IdParam,
  MatchPostingInput,
  MetricsQuery,
  PostingSearchQuery,
  PostingsForResumeInput,
  SaveChatInput,
  UpdateApplicationInput,
  Uuid,
  UploadResumeFields,
  type ApplicationDto,
  type DocumentDto,
  type JobDto,
  type HomeDto,
  type PostingDto,
  type SuggestionActionDto,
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

  /**
   * Where the user works from: their own choice (x-home-country), else the location in their latest
   * resume, else their device's time zone (x-timezone). Null when none of these tells us.
   */
  const resolveHome = async (c: C): Promise<HomeDto | null> => {
    const choice = c.req.header("x-home-country")?.trim().toUpperCase();
    if (choice && /^[A-Z]{2}$/.test(choice)) return { code: choice, name: countryShort(choice), from: "choice" };
    const [r] = await asUser(c, (q) =>
      q.query<{ raw_text: string | null }>(
        "select raw_text from public.documents where user_id = $1 and kind = 'resume' and status = 'ready' order by created_at desc limit 1",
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
      const note = `${doc.title}\n(The original file isn't stored on this server — showing the text HireLens extracted from it. Re-upload the file to restore the original.)\n\n`;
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
    return c.json({ chats: rows.map((r) => ({ id: r.id, title: r.title, updatedAt: new Date(r.updated_at).toISOString() })) });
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
          q.query<{ id: string }>("select id from public.documents where user_id = $1 and kind = 'resume' and status = 'ready' order by created_at desc limit 1", [pr.userId]),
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
              ? `Found ${ranked.found.total} posting${ranked.found.total === 1 ? "" : "s"} in the pool${ranked.found.total > ranked.found.postings.length ? ` — showing the top ${ranked.found.postings.length}` : ""}${ranked.personal ? ", ordered by how well they fit your resume" : ""}.${locationNote(ranked.found.postings)} Open one to see details or run a match.`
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
                  "select id, status from public.documents where user_id = $1 and kind = 'resume' order by (status = 'ready') desc, created_at desc limit 1",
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
