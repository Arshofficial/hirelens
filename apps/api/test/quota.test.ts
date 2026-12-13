import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { isDailyQuotaError, msUntilQuotaReset, quotaDay } from "../src/lib/quota.js";
import { PoolIngestor } from "../src/pool/ingest.js";
import { sample } from "../src/pool/sources.js";
import { RESUME, USER_A, auth, setup } from "./helpers.js";
import { makePdf } from "./pdf.js";

const GEMINI_429 =
  'gemini HTTP 429: {"error":{"code":429,"message":"You exceeded your current quota, please check your plan and billing details. Quota exceeded for metric: generativelanguage.googleapis.com/embed_content_free_tier_requests, limit: 1000, model: gemini-embedding-1.0, description: Embed content requests per day limit exceeded on Free Tier."}}';

describe("daily quota detection", () => {
  it("recognises a used-up free daily quota, not ordinary errors", () => {
    expect(isDailyQuotaError(new Error(GEMINI_429))).toBe(true);
    expect(isDailyQuotaError(new Error("gemini HTTP 500: internal"))).toBe(false);
    expect(isDailyQuotaError(new Error("HTTP 429 rate limited, retry in 2s"))).toBe(false);
  });
  it("waits until just after midnight Pacific, when Google resets the free daily quota", () => {
    // 13 Dec 2026 06:09 UTC = 12 Dec 22:09 PST; reset at 13 Dec 08:00 UTC (+5 min).
    const at = Date.UTC(2026, 11, 13, 6, 9);
    expect(msUntilQuotaReset(at)).toBe((1 * 60 + 56) * 60_000);
    expect(quotaDay(at)).toBe("2026-12-12");
    // Summer (PDT, UTC-7): reset at 07:00 UTC.
    expect(msUntilQuotaReset(Date.UTC(2026, 6, 1, 6, 0))).toBe(65 * 60_000);
  });
});

describe("when the embedding quota is used up", () => {
  let t: Awaited<ReturnType<typeof setup>>;
  beforeAll(async () => {
    t = await setup();
    t.deps.pool = new PoolIngestor(t.deps, [sample()], { embedBatch: 50, maxAgeDays: 365, maxRows: 10_000, budget: 1e7, embedDailyLimit: 5 });
  });
  afterAll(async () => t.db.close());

  it("still saves the resume (usable for matching) and fills in vectors after the quota resets", async () => {
    const spy = vi.spyOn(t.deps.llm, "embed").mockRejectedValue(new Error(GEMINI_429));
    const form = new FormData();
    form.set("kind", "resume");
    form.set("title", "Test Resume – Quota");
    form.set("file", new File([makePdf(RESUME.split("\n"))], "r.pdf", { type: "application/pdf" }));
    const { document } = await (await t.app.request("/v1/documents", { method: "POST", headers: auth(USER_A), body: form })).json();
    await t.drain();
    const { documents } = await (await t.app.request("/v1/documents", { headers: auth(USER_A) })).json();
    expect(documents.find((d: { id: string }) => d.id === document.id).status).toBe("ready");
    const [{ n: missing } = { n: -1 }] = await t.db.query<{ n: number }>("select count(*)::int as n from public.chunks where document_id = $1 and embedding is null", [document.id]);
    expect(missing).toBeGreaterThan(0);

    // Pool embedding hits the same quota: it pauses instead of retrying.
    expect(await t.deps.pool!.embedBatch()).toBe(0);
    expect(await t.deps.pool!.embedBatch()).toBe(0);
    expect(spy.mock.calls.length).toBe(2); // the ingest + one pool attempt, then paused

    // Questions about the resume still get answers: keyword search instead of vectors.
    const { retrieve } = await import("../src/services/chat.js");
    const hits = await retrieve(t.deps, USER_A, "PostgreSQL indexes", { userId: USER_A, subject: USER_A, requestId: "test", budget: 1e6 });
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0]!.content).toMatch(/PostgreSQL/);
    spy.mockRestore();

    // Quota back (new pool, no pause): users' chunks are embedded first, then postings within the daily allowance.
    const pool = new PoolIngestor(t.deps, [sample()], { embedBatch: 50, maxAgeDays: 365, maxRows: 10_000, budget: 1e7, embedDailyLimit: 5 });
    await pool.tick();
    const [{ n: still } = { n: -1 }] = await t.db.query<{ n: number }>("select count(*)::int as n from public.chunks where document_id = $1 and embedding is null", [document.id]);
    expect(still).toBe(0);
    await pool.embedBatch();
    await pool.embedBatch();
    const [{ n: embedded } = { n: -1 }] = await t.db.query<{ n: number }>("select count(*)::int as n from public.postings where embedding is not null");
    expect(embedded).toBe(5); // capped by the daily allowance
  });
});
