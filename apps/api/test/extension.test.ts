import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { RESUME, USER_A, auth, setup } from "./helpers.js";
import { makePdf } from "./pdf.js";

const json = (method: string, headers: Record<string, string>, body?: unknown) => ({
  method,
  headers: { ...headers, "content-type": "application/json" },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});

describe("Hirelens AI browser extension key", () => {
  let t: Awaited<ReturnType<typeof setup>>;
  let appId: string;
  beforeAll(async () => {
    t = await setup({ LLM_RATE_LIMIT_PER_MINUTE: "60" });
    const form = new FormData();
    form.set("kind", "resume");
    form.set("title", "Test Resume – Extension");
    form.set("file", new File([makePdf(RESUME.split("\n"))], "r.pdf", { type: "application/pdf" }));
    const resumeId = (await (await t.app.request("/v1/documents", { method: "POST", headers: auth(USER_A), body: form })).json()).document.id;
    const [row] = await t.db.query<{ id: string }>(
      `insert into public.postings (job_code, source, external_id, title, company, location, remote, url, description, tags)
       values ('HL-TESTEXT','test','test-ext','Test Extension Role','Test Company','Pune, India',false,'https://example.com/test-ext',
               'Test posting. Requirements: Node.js, PostgreSQL, React.','{}') returning id`,
    );
    await t.drain();
    const kit = await t.app.request("/v1/apply-ai/kit", json("POST", auth(USER_A), { postingId: row!.id, resumeId }));
    appId = (await kit.json()).application.id;
  });
  afterAll(() => t.db.close());

  it("shows a prepared kit in the tracker, and records \"couldn't apply\" with the reason", async () => {
    const before = await (await t.app.request("/v1/applications", { headers: auth(USER_A) })).json();
    expect(before.applications).toEqual([expect.objectContaining({ id: appId, status: "preparing", hasKit: true })]);
    const { token } = await (await t.app.request("/v1/extension/token", json("POST", auth(USER_A), {}))).json();
    const ext = { authorization: `Bearer ${token}` };
    const failed = await t.app.request(`/v1/applications/${appId}/failed`, json("POST", ext, { reason: "The form had errors" }));
    expect(failed.status).toBe(200);
    expect((await failed.json()).application).toEqual(expect.objectContaining({ status: "failed", notes: "Couldn't apply: The form had errors" }));
    const list = await (await t.app.request("/v1/ext/applications", { headers: ext })).json();
    expect(list.applications[0]).toEqual(expect.objectContaining({ status: "failed", applied: false }));
    // The person can also set it from the tracker.
    const patched = await t.app.request(`/v1/applications/${appId}`, json("PATCH", auth(USER_A), { status: "preparing" }));
    expect(patched.status).toBe(200);
  });

  it("lists prepared applications, reads one kit, marks it applied — and nothing else", async () => {
    const created = await t.app.request("/v1/extension/token", json("POST", auth(USER_A), {}));
    expect(created.status).toBe(201);
    const { token } = await created.json();
    expect(token).toMatch(/^hle_/);
    const ext = { authorization: `Bearer ${token}` };

    const list = await (await t.app.request("/v1/ext/applications", { headers: ext })).json();
    expect(list.applications).toEqual([expect.objectContaining({ id: appId, company: "Test Company", jobUrl: "https://example.com/test-ext", applied: false })]);
    expect((await t.app.request(`/v1/applications/${appId}/kit`, { headers: ext })).status).toBe(200);
    expect((await t.app.request(`/v1/applications/${appId}/applied`, json("POST", ext, {}))).status).toBe(200);
    expect((await (await t.app.request("/v1/ext/applications", { headers: ext })).json()).applications[0].applied).toBe(true);

    // The details the user typed once (city, notice period…) are readable by the extension, not writable.
    const put = await t.app.request("/v1/apply-details", json("PUT", auth(USER_A), { city: "Test City", noticePeriod: "30 days", expectedPay: "" }));
    expect((await put.json()).details).toEqual({ city: "Test City", noticePeriod: "30 days" });
    expect((await (await t.app.request("/v1/apply-details", { headers: ext })).json()).details.city).toBe("Test City");
    expect((await t.app.request("/v1/apply-details", json("PUT", ext, { city: "Elsewhere" }))).status).toBe(403);

    // Closed to the extension key: documents, account, chats, new keys.
    expect((await t.app.request("/v1/documents", { headers: ext })).status).toBe(403);
    expect((await t.app.request("/v1/account", json("DELETE", ext, { confirm: "test" }))).status).toBe(403);
    expect((await t.app.request("/v1/extension/token", json("POST", ext, {}))).status).toBe(403);

    // A wrong key, or a revoked one, is refused.
    expect((await t.app.request("/v1/ext/applications", { headers: { authorization: "Bearer hle_xxxxxxxxxxxxxxxxxxxxxxxx" } })).status).toBe(401);
    expect((await t.app.request("/v1/extension/token", { method: "DELETE", headers: auth(USER_A) })).status).toBe(204);
    expect((await t.app.request("/v1/ext/applications", { headers: ext })).status).toBe(401);
  });
});
