import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { USER_A, setup } from "./helpers.js";
import { PoolIngestor } from "../src/pool/ingest.js";
import { searchPostings } from "../src/pool/search.js";

const posting = (id: string, title: string) => ({
  externalId: id,
  title,
  company: "Test Co",
  location: "India",
  remote: true,
  country: "IN",
  url: `https://example.com/jobs/${id}`,
  description: "",
  tags: ["react"],
  postedAt: "2026-12-10T10:00:00+00:00",
});

describe("admin pool import", () => {
  let t: Awaited<ReturnType<typeof setup>>;
  const admin = { authorization: `Bearer dev:${USER_A}:admin@example.com`, "content-type": "application/json" };
  const user = { authorization: `Bearer dev:${USER_A}:someone@example.com`, "content-type": "application/json" };
  const post = (headers: Record<string, string>, body: unknown) =>
    t.app.request("/v1/admin/postings/import", { method: "POST", headers, body: JSON.stringify(body) });

  beforeAll(async () => {
    t = await setup({ ADMIN_EMAILS: "admin@example.com" });
    t.deps.pool = new PoolIngestor(t.deps, [], { embedBatch: 0, maxAgeDays: 365, maxRows: 10_000, budget: 1e7 });
  });
  afterAll(async () => t.db.close());

  it("rejects non-admins", async () => {
    expect((await post(user, { source: "linkedin-manual", postings: [posting("1", "Test React Developer")] })).status).toBe(403);
  });

  it("validates the payload", async () => {
    expect((await post(admin, { source: "Bad Source!", postings: [] })).status).toBe(400);
  });

  it("inserts once, then updates on re-import, and the rows are searchable", async () => {
    const body = { source: "linkedin-manual", postings: [posting("1", "Test React Developer"), posting("2", "Test Next.js Engineer")] };
    const first = await (await post(admin, body)).json();
    expect(first).toMatchObject({ received: 2, inserted: 2, updated: 0 });
    const again = await (await post(admin, body)).json();
    expect(again).toMatchObject({ received: 2, inserted: 0, updated: 2 });
    const found = await searchPostings(t.db, { q: "Next.js", limit: 10, offset: 0 });
    expect(found.postings.some((p) => p.title === "Test Next.js Engineer")).toBe(true);
  });
});

describe("pool tick covers several due sources", () => {
  it("runs up to sourcesPerTick sources in one tick", async () => {
    const t = await setup();
    const mk = (key: string) => ({
      key,
      minIntervalMs: 60_000,
      paginated: false,
      fetchPage: async () => ({ postings: [{ ...posting(`${key}-1`, `Test ${key} Engineer`), postedAt: new Date("2026-12-10T10:00:00Z") }], hasMore: false }),
    });
    const pool = new PoolIngestor(t.deps, [mk("ashby:a"), mk("ashby:b"), mk("ashby:c")], { embedBatch: 0, maxAgeDays: 365, maxRows: 10_000, budget: 1e7, sourcesPerTick: 2 });
    const first = await pool.tick(new Date("2026-12-12T10:00:00Z"));
    expect(first.runs.map((r) => r.source).sort()).toEqual(["ashby:a", "ashby:b"]);
    const second = await pool.tick(new Date("2026-12-12T10:00:30Z"));
    expect(second.runs.map((r) => r.source)).toEqual(["ashby:c"]);
    await t.db.close();
  });
});
