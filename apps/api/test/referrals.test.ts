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
    expect(me).toMatchObject({ referred: 0, paidConversions: 0, referredBy: null, rules: { sharePct: 10, minPayoutUsd: 20, paidPlansLive: false } });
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
