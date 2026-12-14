import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { normalizeReferralCode } from "@hirelens/shared";
import { USER_A, USER_B, auth, setup } from "./helpers.js";

const USER_C = "33333333-3333-4333-8333-333333333333";
const claim = (user: string, code: string) => ({ method: "POST", headers: { ...auth(user), "content-type": "application/json" }, body: JSON.stringify({ code }) });

describe("referral codes", () => {
  it("normalise from what people type", () => {
    expect(normalizeReferralCode(" hlr-7k2qm9 ")).toBe("HLR-7K2QM9");
    expect(normalizeReferralCode("7K2QM9")).toBe("HLR-7K2QM9");
    expect(normalizeReferralCode("HLR 7K2 QM9")).toBe("HLR-7K2QM9");
    expect(normalizeReferralCode("HLR-7K2QM0")).toBeNull(); // 0 isn't used
    expect(normalizeReferralCode("hello")).toBeNull();
  });
});

describe("referrals API", () => {
  let t: Awaited<ReturnType<typeof setup>>;
  let codeA = "";
  beforeAll(async () => {
    t = await setup();
  });
  afterAll(() => t.db.close());

  it("every user gets one stable code", async () => {
    const me = await (await t.app.request("/v1/referrals/me", { headers: auth(USER_A) })).json();
    expect(me.code).toMatch(/^HLR-[2-9A-HJKMNP-Z]{6}$/);
    expect(me).toMatchObject({ referred: 0, paidConversions: 0, referredBy: null, earnings: { pending: 0, paid: 0 }, rules: { sharePct: 10, minPayoutInr: 100, paidPlansLive: false, firstPaymentOnly: true } });
    codeA = me.code;
    expect((await (await t.app.request("/v1/referrals/me", { headers: auth(USER_A) })).json()).code).toBe(codeA);
  });

  it("the public check says only valid or not", async () => {
    expect(await (await t.app.request(`/public/referral/${codeA.toLowerCase()}`)).json()).toEqual({ valid: true, code: codeA });
    expect(await (await t.app.request("/public/referral/HLR-222222")).json()).toEqual({ valid: false, code: "HLR-222222" });
    expect(await (await t.app.request("/public/referral/nope")).json()).toEqual({ valid: false });
  });

  it("a new user can claim a code once; the referrer sees the count", async () => {
    expect((await t.app.request("/v1/referrals/claim", claim(USER_B, "garbage"))).status).toBe(400);
    expect((await t.app.request("/v1/referrals/claim", claim(USER_B, "HLR-222222"))).status).toBe(404);
    expect((await t.app.request("/v1/referrals/claim", claim(USER_A, codeA))).status).toBe(400); // own code
    expect((await t.app.request("/v1/referrals/claim", claim(USER_B, codeA.toLowerCase()))).status).toBe(201);
    expect((await t.app.request("/v1/referrals/claim", claim(USER_B, codeA))).status).toBe(200); // same code again is fine
    const codeC = (await (await t.app.request("/v1/referrals/me", { headers: auth(USER_C) })).json()).code;
    expect((await t.app.request("/v1/referrals/claim", claim(USER_B, codeC))).status).toBe(409); // can't switch referrer
    expect((await (await t.app.request("/v1/referrals/me", { headers: auth(USER_A) })).json()).referred).toBe(1);
    expect((await (await t.app.request("/v1/referrals/me", { headers: auth(USER_B) })).json()).referredBy).toBe(codeA);
  });

  it("an account in use for over a week can't add a referrer later", async () => {
    await t.db.query(
      "insert into public.chats (id, user_id, title, created_at) values ('44444444-4444-4444-8444-444444444444', $1, 'Test old chat', now() - interval '10 days')",
      [USER_C],
    );
    expect((await t.app.request("/v1/referrals/claim", claim(USER_C, codeA))).status).toBe(409);
  });
});

describe("account deletion", () => {
  let t: Awaited<ReturnType<typeof setup>>;
  beforeAll(async () => {
    t = await setup();
  });
  afterAll(() => t.db.close());

  it("needs the account email typed, then removes everything the user owns", async () => {
    const del = (confirm: string) => t.app.request("/v1/me", { method: "DELETE", headers: { ...auth(USER_A), "content-type": "application/json" }, body: JSON.stringify({ confirm }) });
    await t.app.request("/v1/referrals/me", { headers: auth(USER_A) });
    await t.app.request("/v1/chats/55555555-5555-4555-8555-555555555555", {
      method: "PUT",
      headers: { ...auth(USER_A), "content-type": "application/json" },
      body: JSON.stringify({ title: "Test chat", messages: [{ role: "user", text: "Test hello" }] }),
    });
    const form = new FormData();
    form.set("kind", "resume");
    form.set("title", "Test Resume – Delete");
    const { makePdf } = await import("./pdf.js");
    form.set("file", new File([makePdf(["Test Resume", "Test line about React and Node.js"])], "r.pdf", { type: "application/pdf" }));
    await t.app.request("/v1/documents", { method: "POST", headers: auth(USER_A), body: form });
    await t.drain();
    // B keeps their own data.
    await t.app.request("/v1/referrals/me", { headers: auth(USER_B) });

    expect((await del("someone@else.com")).status).toBe(400);
    const res = await del("TEST@example.com");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ deleted: true, signInRemoved: true });
    for (const [table, col] of [["documents", "user_id"], ["chats", "user_id"], ["chunks", "user_id"], ["referral_codes", "user_id"], ["jobs", "user_id"]] as const) {
      const [{ n }] = (await t.db.query<{ n: number }>(`select count(*)::int as n from public.${table} where ${col} = $1`, [USER_A])) as [{ n: number }];
      expect(n, table).toBe(0);
    }
    const [{ n }] = (await t.db.query<{ n: number }>("select count(*)::int as n from public.referral_codes where user_id = $1", [USER_B])) as [{ n: number }];
    expect(n).toBe(1);
  });
});

describe("storage caps", () => {
  let t: Awaited<ReturnType<typeof setup>>;
  beforeAll(async () => {
    t = await setup({ MAX_CHATS_PER_USER: "10" });
  });
  afterAll(() => t.db.close());

  it("an account can't keep more chats than the cap, but can still update existing ones", async () => {
    const put = (i: number) =>
      t.app.request(`/v1/chats/66666666-6666-4666-8666-${String(i).padStart(12, "0")}`, {
        method: "PUT",
        headers: { ...auth(USER_A), "content-type": "application/json" },
        body: JSON.stringify({ title: `Test chat ${i}`, messages: [] }),
      });
    for (let i = 0; i < 10; i++) expect((await put(i)).status).toBe(200);
    expect((await put(10)).status).toBe(413);
    expect((await put(3)).status).toBe(200);
  });
});

describe("global AI capacity", () => {
  it("stops user AI calls once all users together reach the daily cap; system work isn't counted", async () => {
    const { assertGlobalBudget } = await import("../src/services/limits.js");
    const t = await setup();
    await t.db.query("insert into public.token_usage_daily (subject, day, tokens) values ('test-user-1', (now() at time zone 'utc')::date, 6000), ('system:pool-embeds', (now() at time zone 'utc')::date, 900000)");
    await expect(assertGlobalBudget(t.db, 10_000, 1000)).resolves.toBeUndefined();
    await t.db.query("insert into public.token_usage_daily (subject, day, tokens) values ('test-user-2', (now() at time zone 'utc')::date, 3500)");
    await expect(assertGlobalBudget(t.db, 10_000, 1000)).rejects.toMatchObject({ code: "BUDGET_EXCEEDED" });
    await t.db.close();
  });
});

describe("chat deletion across devices", () => {
  it("a deleted chat can't be re-uploaded by another device, and the list tells devices what was deleted", async () => {
    const t = await setup();
    const id = "77777777-7777-4777-8777-777777777777";
    const put = (user = USER_A) =>
      t.app.request(`/v1/chats/${id}`, {
        method: "PUT",
        headers: { ...auth(user), "content-type": "application/json" },
        body: JSON.stringify({ title: "Test chat to delete", messages: [{ role: "user", text: "Test" }] }),
      });
    expect((await put()).status).toBe(200);
    expect((await t.app.request(`/v1/chats/${id}`, { method: "DELETE", headers: auth(USER_A) })).status).toBe(204);
    // The phone still had a copy and tries to save it again.
    const again = await put();
    expect(again.status).toBe(409);
    expect((await again.json()).error.details).toMatchObject({ deleted: true });
    const list = await (await t.app.request("/v1/chats", { headers: auth(USER_A) })).json();
    expect(list.chats).toEqual([]);
    expect(list.deleted).toEqual([id]);
    // Another user is unaffected by A's deletion.
    expect((await put(USER_B)).status).toBe(200);
    await t.db.close();
  });
});
