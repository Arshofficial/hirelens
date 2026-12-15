import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { WebSocketServer } from "ws";
import { z } from "zod";
import { isAllowedUrl } from "./guard.js";
import { LiveSession } from "./session.js";
import { isShared, openBrowser, providersFromEnv } from "./providers.js";

/**
 * Hirelens AI Live Apply service. Only the Hirelens AI API (holding LIVE_SECRET) can open a session;
 * the user's browser then connects to that one session with its own token.
 */
const PORT = Number(process.env.PORT ?? 8790);
const SECRET = process.env.LIVE_SECRET ?? "";
const MAX_SESSIONS = Number(process.env.LIVE_MAX_SESSIONS ?? 2);
const IDLE_MS = Number(process.env.LIVE_IDLE_MS ?? 5 * 60_000);
// Test phase: 2 minutes per browser (Browserless free cap), a backup takes over, 5 minutes in all.
const MAX_MS = Number(process.env.LIVE_MAX_MS ?? 5 * 60_000);
const SEGMENT_MS = Number(process.env.LIVE_SEGMENT_MS ?? 2 * 60_000);
// Tests only: open this page instead of the employer's, and allow local addresses. Ignored in production.
const TEST_TARGET = process.env.NODE_ENV !== "production" ? process.env.LIVE_TEST_TARGET : undefined;
const ORIGINS = (process.env.LIVE_WEB_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean);

const CreateSession = z.object({
  url: z.url(),
  viewport: z.object({ width: z.number().int().min(320).max(1440), height: z.number().int().min(480).max(1200), mobile: z.boolean() }),
  fill: z.object({
    fields: z.record(z.string(), z.string().max(300)),
    coverNote: z.string().max(4000).optional(),
    answers: z.array(z.object({ question: z.string().max(300), answer: z.string().max(2000) })).max(10).optional(),
  }),
  resume: z
    .union([
      z.object({ kind: z.literal("file"), name: z.string().max(120), mimeType: z.string().max(120), base64: z.string().max(8_000_000) }),
      z.object({ kind: z.literal("html"), name: z.string().max(120), html: z.string().max(200_000) }),
    ])
    .optional(),
});

const providers = providersFromEnv();

const sessions = new Map<string, LiveSession>();

/** Render the tailored resume (plain text → simple, print-ready HTML) to a PDF in the same browser. */
async function htmlToPdf(html: string): Promise<Buffer> {
  const { browser: b, provider } = await openBrowser(providers);
  const ctx = await b.newContext({ javaScriptEnabled: false });
  try {
    const page = await ctx.newPage();
    await page.route("**/*", (r) => (r.request().url().startsWith("data:") || r.request().url() === "about:blank" ? r.continue() : r.abort()));
    await page.setContent(html, { waitUntil: "domcontentloaded" });
    // The resume's own @page size and margins (matched to the user's uploaded resume) decide the layout.
    return await page.pdf({ preferCSSPageSize: true, printBackground: true });
  } finally {
    await ctx.close();
    if (!isShared(provider)) await b.close().catch(() => undefined);
  }
}

const json = (res: ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
};
const authorized = (req: IncomingMessage) => {
  const got = Buffer.from((req.headers.authorization ?? "").replace(/^Bearer\s+/i, ""));
  const want = Buffer.from(SECRET);
  return SECRET.length >= 16 && got.length === want.length && timingSafeEqual(got, want);
};
const readBody = (req: IncomingMessage, max = 12_000_000) =>
  new Promise<string>((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > max) {
        reject(new Error("too large"));
        req.destroy();
      } else chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });

const server = createServer(async (req, res) => {
  try {
    if (req.method === "GET" && (req.url === "/health" || req.url === "/"))
      return json(res, 200, { ok: true, sessions: sessions.size, max: MAX_SESSIONS, providers: providers.map((p) => p.name) });
    if (req.method === "POST" && req.url === "/sessions") {
      if (!authorized(req)) return json(res, 401, { error: "unauthorized" });
      const parsed = CreateSession.safeParse(JSON.parse(await readBody(req)));
      if (!parsed.success) return json(res, 400, { error: "invalid", detail: parsed.error.issues.slice(0, 3) });
      const input = parsed.data;
      if (TEST_TARGET) input.url = TEST_TARGET;
      else if (!(await isAllowedUrl(input.url))) return json(res, 400, { error: "url_not_allowed" });
      if (sessions.size >= MAX_SESSIONS) return json(res, 429, { error: "busy" });
      const resume = input.resume
        ? input.resume.kind === "file"
          ? { name: input.resume.name, mimeType: input.resume.mimeType, buffer: Buffer.from(input.resume.base64, "base64") }
          : { name: input.resume.name, mimeType: "application/pdf", buffer: await htmlToPdf(input.resume.html) }
        : undefined;
      const s = new LiveSession({ url: input.url, viewport: input.viewport, fill: input.fill, resume }, (id) => sessions.delete(id), TEST_TARGET ? async () => true : undefined);
      s.segmentMs = SEGMENT_MS;
      s.maxMs = MAX_MS;
      sessions.set(s.id, s);
      // Start loading in the background; the user sees it as soon as they connect.
      void s.start(providers).catch(() => void s.close("failed to open the page"));
      return json(res, 201, { id: s.id, token: s.token, expiresAt: new Date(s.createdAt + MAX_MS).toISOString() });
    }
    // A resume (print-ready HTML) as a PDF, for downloads and the Android app's apply browser.
    if (req.method === "POST" && req.url === "/pdf") {
      if (!authorized(req)) return json(res, 401, { error: "unauthorized" });
      const body = JSON.parse((await readBody(req)) || "{}") as { html?: unknown };
      if (typeof body.html !== "string" || body.html.length > 200_000) return json(res, 400, { error: "bad_request" });
      const pdf = await htmlToPdf(body.html);
      res.writeHead(200, { "content-type": "application/pdf", "content-length": pdf.length });
      return res.end(pdf);
    }
    if (req.method === "DELETE" && req.url?.startsWith("/sessions/")) {
      if (!authorized(req)) return json(res, 401, { error: "unauthorized" });
      await sessions.get(req.url.split("/")[2] ?? "")?.close("closed");
      return json(res, 200, { ok: true });
    }
    json(res, 404, { error: "not_found" });
  } catch (e) {
    json(res, 500, { error: "internal", message: (e as Error).message.slice(0, 200) });
  }
});

const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
server.on("upgrade", (req, socket, head) => {
  const url = new URL(req.url ?? "/", "http://x");
  const m = url.pathname.match(/^\/sessions\/([a-f0-9]{24})\/stream$/);
  const s = m ? sessions.get(m[1]!) : undefined;
  const origin = req.headers.origin ?? "";
  const tokenOk = s && Buffer.from(url.searchParams.get("token") ?? "").equals(Buffer.from(s.token));
  if (!s || !tokenOk || (ORIGINS.length && !ORIGINS.includes(origin))) {
    socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => s.attach(ws));
});

// Idle and lifetime limits: nothing lingers, nothing is kept.
setInterval(() => {
  const now = Date.now();
  for (const s of sessions.values()) {
    if (now - s.createdAt > MAX_MS) void s.close("your 5 test minutes are up");
    else if (now - s.lastActive > IDLE_MS) void s.close("closed after 5 minutes without activity");
  }
}, 2_000).unref();

server.listen(PORT, () => console.log(JSON.stringify({ msg: "live_listening", port: PORT, maxSessions: MAX_SESSIONS })));
for (const sig of ["SIGTERM", "SIGINT"] as const)
  process.on(sig, () => {
    void Promise.all([...sessions.values()].map((s) => s.close("server restarting"))).finally(() => process.exit(0));
  });
