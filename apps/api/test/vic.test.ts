import { createHmac } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { USER_A, USER_B, auth, setup } from "./helpers.js";

const SECRET = "test-app-secret";
const WA = "447700900123"; // Test number (UK drama range)

describe("Vic, the WhatsApp assistant", () => {
  let t: Awaited<ReturnType<typeof setup>>;
  const sent: { to: string; body: string }[] = [];
  const realFetch = globalThis.fetch;
  beforeAll(async () => {
    t = await setup({
      WHATSAPP_TOKEN: "test-token",
      WHATSAPP_PHONE_NUMBER_ID: "123456",
      WHATSAPP_APP_SECRET: SECRET,
      WHATSAPP_VERIFY_TOKEN: "test-verify",
      WEB_ORIGINS: "https://test.hirelens.example",
      VIC_SIGNUP_CAP: "1",
      VIC_MAX_MESSAGES_PER_DAY: "4",
      ADMIN_EMAILS: "test@example.com",
    });
    vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
      if (String(url).startsWith("https://graph.facebook.com/")) {
        const b = JSON.parse(String(init!.body));
        sent.push({ to: b.to, body: b.text.body });
        return new Response(JSON.stringify({ messages: [{ id: "wamid.test" }] }), { status: 200 });
      }
      return realFetch(url as RequestInfo, init);
    });
  });
  afterEach(() => (sent.length = 0));
  afterAll(async () => {
    vi.restoreAllMocks();
    await t.db.close();
  });

  let n = 0;
  const inbound = (text: string, from = WA, signWith = SECRET) => {
    const body = JSON.stringify({ entry: [{ changes: [{ value: { messages: [{ from, id: `wamid.in.${++n}`, type: "text", text: { body: text } }] } }] }] });
    const sig = `sha256=${createHmac("sha256", signWith).update(body).digest("hex")}`;
    return t.app.request("/webhooks/whatsapp", { method: "POST", headers: { "content-type": "application/json", "x-hub-signature-256": sig }, body });
  };

  it("verifies the webhook with Meta's challenge", async () => {
    expect(await (await t.app.request("/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=test-verify&hub.challenge=42")).text()).toBe("42");
    expect((await t.app.request("/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=42")).status).toBe(403);
  });

  it("rejects messages without Meta's signature", async () => {
    expect((await inbound("hi", WA, "not-the-secret")).status).toBe(401);
    expect(sent).toHaveLength(0);
  });

  it("first reply says it's an AI, explains, and shares the sign-up link marked as Vic's", async () => {
    expect((await inbound("Hi, what is Hirelens AI?")).status).toBe(200);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.to).toBe(WA);
    expect(sent[0]!.body).toMatch(/^Hi, I'm Vic, an AI assistant from Hirelens AI \(not a person\)/);
    expect(sent[0]!.body).toContain("Reply STOP");
    expect(sent[0]!.body).toContain("https://test.hirelens.example/login/?mode=signup&src=vic");
    // Next message: no repeated disclosure.
    await inbound("Does it work for UK jobs?");
    expect(sent[1]!.body).not.toMatch(/^Hi, I'm Vic/);
  });

  it("a webhook retry of the same message doesn't produce a second reply", async () => {
    const body = JSON.stringify({ entry: [{ changes: [{ value: { messages: [{ from: WA, id: "wamid.dup", type: "text", text: { body: "hello again" } }] } }] }] });
    const headers = { "content-type": "application/json", "x-hub-signature-256": `sha256=${createHmac("sha256", SECRET).update(body).digest("hex")}` };
    await t.app.request("/webhooks/whatsapp", { method: "POST", headers, body });
    await t.app.request("/webhooks/whatsapp", { method: "POST", headers, body });
    expect(sent).toHaveLength(1);
  });

  it("STOP: one confirmation, then silence until START", async () => {
    await inbound("STOP");
    expect(sent.map((s) => s.body)).toEqual(["Done. I won't message you again. If you change your mind, send START."]);
    await inbound("are you there?");
    await inbound("stop");
    expect(sent).toHaveLength(1);
    await inbound("START");
    expect(sent[1]!.body).toMatch(/^Hi, I'm Vic, an AI assistant/);
  });

  it("daily limit per person: one closing note, then silence", async () => {
    const other = "447700900456";
    for (let i = 0; i < 6; i++) await inbound(`question ${i}`, other);
    const mine = sent.filter((s) => s.to === other);
    expect(mine).toHaveLength(5);
    expect(mine[4]!.body).toContain("That's all I can answer today");
  });

  it("signups from Vic's link are counted; at the cap Vic stops sharing the link", async () => {
    const res = await t.app.request("/v1/me/source", { method: "POST", headers: { ...auth(USER_A), "content-type": "application/json" }, body: JSON.stringify({ source: "vic" }) });
    expect((await res.json()).source).toBe("vic");
    // Set once: a later different source doesn't overwrite it.
    await t.app.request("/v1/me/source", { method: "POST", headers: { ...auth(USER_A), "content-type": "application/json" }, body: JSON.stringify({ source: "other" }) });
    const stats = await (await t.app.request("/v1/admin/vic", { headers: auth(USER_A) })).json();
    expect(stats).toMatchObject({ enabled: true, signups: 1, cap: 1 });
    expect(stats.contacts).toBeGreaterThanOrEqual(2);
    await inbound("how do I sign up?", "447700900789");
    expect(sent[0]!.body).not.toContain("src=vic");
  });

  it("stats are admin-only and hold no numbers", async () => {
    expect((await t.app.request("/v1/admin/vic", { headers: { authorization: `Bearer dev:${USER_B}:someone@example.com` } })).status).toBe(403);
    const body = JSON.stringify(await (await t.app.request("/v1/admin/vic", { headers: auth(USER_A) })).json());
    expect(body).not.toContain(WA);
  });
});
