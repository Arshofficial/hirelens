import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { DEMO_HEADER } from "@hirelens/shared";
import { createAuthenticator, type Principal } from "./auth.js";
import type { Deps } from "./deps.js";
import { AppError, toErrorBody } from "./lib/errors.js";
import type { Logger } from "./lib/logger.js";
import type { CallCtx } from "./llm/service.js";
import { hitRateLimit } from "./services/limits.js";
import { registerRoutes } from "./routes/v1.js";
import { registerWhatsApp } from "./routes/whatsapp.js";
import { registerBilling } from "./routes/billing.js";
import { sha256 } from "./lib/text.js";

export type AppVars = { requestId: string; log: Logger; principal: Principal };
export type AppEnv = { Variables: AppVars };

export function callCtx(p: Principal, requestId: string): CallCtx {
  return { userId: p.userId, subject: p.subject, requestId, budget: p.budget };
}

export function createApp(deps: Deps) {
  const app = new Hono<AppEnv>();
  const authenticate = createAuthenticator(deps.env);
  const startedAt = Date.now();

  // ---- request id + structured access log ----
  app.use("*", async (c, next) => {
    const incoming = c.req.header("x-request-id");
    const requestId = incoming && /^[\w-]{8,64}$/.test(incoming) ? incoming : randomUUID();
    const log = deps.log.child({ requestId });
    c.set("requestId", requestId);
    c.set("log", log);
    c.header("x-request-id", requestId);
    const t0 = performance.now();
    await next();
    log.info({ method: c.req.method, path: c.req.path, status: c.res.status, ms: Math.round(performance.now() - t0) }, "request");
  });

  app.use(
    "*",
    cors({
      origin: (origin) => {
        const allowed = deps.env.WEB_ORIGINS.split(",").map((s) => s.trim());
        if (allowed.includes(origin)) return origin;
        // Local development: also allow the web app opened from another device on the same network.
        if (deps.env.NODE_ENV !== "production" && /^http:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+):3000$/.test(origin)) return origin;
        return null;
      },
      allowHeaders: ["authorization", "content-type", "x-request-id", "x-timezone", "x-home-country", DEMO_HEADER],
      exposeHeaders: ["x-request-id"],
      maxAge: 600,
    }),
  );

  // ---- one typed error format for everything ----
  app.onError((err, c) => {
    const requestId = c.get("requestId") ?? "unknown";
    const appErr =
      err instanceof AppError
        ? err
        : err.name === "TimeoutError" || err.name === "RetryableError" || err.name === "AllProvidersFailedError"
          ? new AppError("UPSTREAM_ERROR", "The AI is busy right now. Your progress is saved; try again in a moment.")
          : new AppError("INTERNAL", "Something went wrong");
    if (appErr.status >= 500) (c.get("log") ?? deps.log).error({ err }, "unhandled_error");
    return c.json(toErrorBody(appErr, requestId), appErr.status as 400);
  });
  app.notFound((c) => c.json(toErrorBody(new AppError("NOT_FOUND", "Route not found"), c.get("requestId")), 404));

  // ---- health (used by the web app as a cold-start warm-up ping) ----
  app.get("/health", (c) => c.json({ ok: true, uptimeS: Math.round((Date.now() - startedAt) / 1000) }));
  app.get("/health/ready", async (c) => {
    await deps.db.query("select 1");
    return c.json({ ok: true, db: true, provider: deps.llm.provider.name, model: deps.llm.provider.generationModel });
  });

  // ---- public feed health (keep-alive workflow): counts and yes/no only, never error text (it can echo URLs/keys) ----
  app.get("/health/feed", async (c) => {
    const { poolStats } = await import("./pool/search.js");
    const s = await poolStats(deps.db);
    return c.json({
      ok: true,
      poolEnabled: Boolean(deps.pool),
      total: s.total,
      embedded: s.embedded,
      addedLast24h: s.addedLast24h,
      newestPostedAt: s.newestPostedAt,
      sources: s.sources.map((x) => ({ source: x.source, postings: x.postings, lastRunAt: x.lastRunAt, failing: Boolean(x.lastError) })),
    });
  });

  // ---- local diagnostics: which AI providers answer right now (disabled in production) ----
  app.get("/health/llm", async (c) => {
    if (deps.env.NODE_ENV === "production") throw new AppError("NOT_FOUND", "Route not found");
    const { FallbackProvider, describeFailure } = await import("./llm/fallback.js");
    const chain = deps.llm.provider instanceof FallbackProvider ? deps.llm.provider.providers : [deps.llm.provider];
    const results = [];
    for (const p of chain) {
      const t0 = performance.now();
      try {
        await p.generateJson(
          { system: "Reply with JSON.", prompt: 'Return {"ok": true}', jsonSchema: { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"] } },
          AbortSignal.timeout(20_000),
        );
        results.push({ provider: p.name, model: p.generationModel, ok: true, ms: Math.round(performance.now() - t0) });
      } catch (e) {
        results.push({ provider: p.name, model: p.generationModel, ok: false, reason: describeFailure(e), detail: (e as Error).message.slice(0, 300) });
      }
    }
    let embedding: Record<string, unknown>;
    try {
      const { vectors } = await deps.llm.embedder.embed(["health check"], "query", AbortSignal.timeout(20_000));
      embedding = { provider: deps.llm.embedder.name, model: deps.llm.embedder.embeddingModel, ok: true, dim: vectors[0]?.length };
    } catch (e) {
      embedding = { provider: deps.llm.embedder.name, model: deps.llm.embedder.embeddingModel, ok: false, reason: describeFailure(e), detail: (e as Error).message.slice(0, 300) };
    }
    return c.json({ results, embedding });
  });

  // ---- cron entry point: Supabase pg_cron + pg_net POSTs here ----
  let lastCronTick = 0;
  app.post("/internal/pool/tick", async (c) => {
    const secret = deps.env.CRON_SECRET;
    if (!secret || c.req.header("x-cron-secret") !== secret) throw new AppError("UNAUTHORIZED", "Bad cron secret");
    if (!deps.pool) return c.json({ status: "disabled" });
    // pg_cron may call more often than POOL_TICK_MS; refreshes are spaced out to spare the small database.
    const now = Date.now();
    if (now - lastCronTick < deps.env.POOL_TICK_MS - 5_000) return c.json({ status: "skipped", nextInMs: deps.env.POOL_TICK_MS - (now - lastCronTick) });
    lastCronTick = now;
    return c.json({ result: await deps.pool.tick() });
  });

  // ---- /v1: auth → rate limit ----
  app.use("/v1/*", bodyLimit({ maxSize: deps.env.MAX_UPLOAD_BYTES + 64 * 1024, onError: () => { throw new AppError("PAYLOAD_TOO_LARGE", "Request body too large"); } }));
  app.use("/v1/*", async (c, next) => {
    const ip = c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
    const bearer = c.req.header("authorization")?.replace(/^Bearer\s+/i, "").trim() ?? "";
    // The Hirelens AI browser extension signs in with its own key, limited to reading prepared applications and marking them applied.
    const principal = bearer.startsWith("hle_") ? await extensionPrincipal(deps, bearer, c.req.method, new URL(c.req.url).pathname) : await authenticate(c.req.raw.headers, ip);
    c.set("principal", principal);
    await hitRateLimit(deps.db, principal.subject, "api", deps.env.RATE_LIMIT_PER_MINUTE);
    await next();
  });

  registerRoutes(app, deps);
  registerBilling(app, deps);
  const web = (deps.env.WEB_ORIGINS.split(",")[0] ?? "").trim().replace(/\/$/, "");
  registerWhatsApp(app, deps, { signupUrl: `${web}/login/?mode=signup&src=vic`, docsUrl: `${web}/docs/` });
  return app;
}

const EXT_ALLOWED: [string, RegExp][] = [
  ["GET", /^\/v1\/ext\/applications$/],
  ["GET", /^\/v1\/apply-details$/],
  ["GET", /^\/v1\/applications\/[0-9a-f-]{36}\/(kit|resume-file)$/],
  ["POST", /^\/v1\/applications\/[0-9a-f-]{36}\/(applied|failed)$/],
];

/** A browser extension key (hle_…): who it belongs to, and only the few routes the extension needs. */
async function extensionPrincipal(deps: Deps, token: string, method: string, path: string): Promise<Principal> {
  if (!/^hle_[\w-]{20,64}$/.test(token)) throw new AppError("UNAUTHORIZED", "Connect the extension again from Hirelens AI");
  const [row] = await deps.db.query<{ user_id: string }>(
    "update public.connector_keys set last_used_at = now() where token_hash = $1 and client = 'extension' returning user_id",
    [sha256(token)],
  );
  if (!row) throw new AppError("UNAUTHORIZED", "Connect the extension again from Hirelens AI");
  if (!EXT_ALLOWED.some(([m, re]) => m === method && re.test(path))) throw new AppError("FORBIDDEN", "Not available to the extension");
  return { userId: row.user_id, email: null, demo: false, isAdmin: false, subject: row.user_id, budget: deps.env.DAILY_TOKEN_BUDGET };
}
