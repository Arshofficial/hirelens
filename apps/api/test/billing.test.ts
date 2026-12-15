import { createHmac } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { RESUME, USER_A, USER_B, auth, setup } from "./helpers.js";
import { makePdf } from "./pdf.js";

const json = (method: string, headers: Record<string, string>, body?: unknown) => ({
  method,
  headers: { ...headers, "content-type": "application/json" },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});
const SECRET = "test_secret_key_123";
const WEBHOOK = "test_webhook_secret_456";

describe("payments: free kits, a pass, referral earnings", () => {
  let t: Awaited<ReturnType<typeof setup>>;
  const postings: string[] = [];
  let resumeId = "";
  beforeAll(async () => {
    t = await setup({ PAYWALL: "true", FREE_KITS: "2", RAZORPAY_KEY_ID: "rzp_test_TestKey", RAZORPAY_KEY_SECRET: SECRET, RAZORPAY_WEBHOOK_SECRET: WEBHOOK, LLM_RATE_LIMIT_PER_MINUTE: "60" });
    const form = new FormData();
    form.set("kind", "resume");
    form.set("title", "Test Resume – Billing");
    form.set("file", new File([makePdf(RESUME.split("\n"))], "r.pdf", { type: "application/pdf" }));
    resumeId = (await (await t.app.request("/v1/documents", { method: "POST", headers: auth(USER_A), body: form })).json()).document.id;
    for (let i = 0; i < 4; i++) {
      const [row] = await t.db.query<{ id: string }>(
        `insert into public.postings (job_code, source, external_id, title, company, location, remote, url, description, tags)
         values ($1,'test',$2,'Test Billing Role','Test Company','Pune, India',false,'https://example.com/test-bill','Test posting. Requirements: Node.js, React.','{}') returning id`,
        [`HL-TESTBL${i}`, `test-bill-${i}`],
      );
      postings.push(row!.id);
    }
    await t.drain();
    // USER_A joined with USER_B's referral code.
    const code = (await (await t.app.request("/v1/referrals/me", { headers: auth(USER_B) })).json()).code;
    expect((await t.app.request("/v1/referrals/claim", json("POST", auth(USER_A), { code }))).status).toBeLessThan(300);
  });
  afterAll(() => {
    vi.unstubAllGlobals();
    return t.db.close();
  });
  const kit = (i: number) => t.app.request("/v1/apply-ai/kit", json("POST", auth(USER_A), { postingId: postings[i], resumeId }));

  it("gives the free kits, then asks for a pass; a verified payment grants it and credits the referrer once", async () => {
    expect((await kit(0)).status).toBeLessThan(300);
    expect((await kit(1)).status).toBeLessThan(300);
    expect((await kit(0)).status).toBeLessThan(300); // the same job again is not a new kit
    const blocked = await kit(2);
    expect(blocked.status).toBe(402);
    expect((await blocked.json()).error.code).toBe("PAYMENT_REQUIRED");

    const billing = await (await t.app.request("/v1/billing?country=IN", { headers: auth(USER_A) })).json();
    expect(billing).toMatchObject({ paywall: true, freeKits: 2, kitsUsed: 2, pass: null, region: "india", prices: { month: 10000, year: 60000 }, payable: true });
    const abroad = await (await t.app.request("/v1/billing?country=GB", { headers: auth(USER_A) })).json();
    expect(abroad).toMatchObject({ region: "intl", prices: { month: 10000, year: 60000 }, payable: false });
    expect((await t.app.request("/v1/billing/order", json("POST", auth(USER_A), { plan: "year", country: "GB" }))).status).toBe(409);

    // Razorpay's order API, stood in for.
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", async (url: string | URL | Request, init?: RequestInit) =>
      String(url).startsWith("https://api.razorpay.com/v1/orders")
        ? new Response(JSON.stringify({ id: "order_TestA1", amount: JSON.parse(String(init?.body)).amount }), { status: 200 })
        : real(url, init),
    );
    const order = await t.app.request("/v1/billing/order", json("POST", auth(USER_A), { plan: "month", country: "IN" }));
    expect(order.status).toBe(201);
    expect(await order.json()).toMatchObject({ orderId: "order_TestA1", amount: 10000, currency: "INR", keyId: "rzp_test_TestKey" });

    expect((await t.app.request("/v1/billing/verify", json("POST", auth(USER_A), { orderId: "order_TestA1", paymentId: "pay_TestA1", signature: "0".repeat(64) }))).status).toBe(400);
    const sig = createHmac("sha256", SECRET).update("order_TestA1|pay_TestA1").digest("hex");
    expect((await t.app.request("/v1/billing/verify", json("POST", auth(USER_B), { orderId: "order_TestA1", paymentId: "pay_TestA1", signature: sig }))).status).toBe(404); // not B's order
    const ok = await t.app.request("/v1/billing/verify", json("POST", auth(USER_A), { orderId: "order_TestA1", paymentId: "pay_TestA1", signature: sig }));
    expect(ok.status).toBe(200);
    expect((await ok.json()).pass).toMatchObject({ plan: "month" });
    expect((await kit(2)).status).toBeLessThan(300); // pass: kits again

    // The webhook for the same payment changes nothing (granted once).
    const hook = JSON.stringify({ event: "payment.captured", payload: { payment: { entity: { id: "pay_TestA1", order_id: "order_TestA1" } } } });
    const bad = await t.app.request("/webhooks/razorpay", { method: "POST", headers: { "x-razorpay-signature": "nope" }, body: hook });
    expect(bad.status).toBe(401);
    const good = await t.app.request("/webhooks/razorpay", { method: "POST", headers: { "x-razorpay-signature": createHmac("sha256", WEBHOOK).update(hook).digest("hex") }, body: hook });
    expect(good.status).toBe(200);
    const [pass] = await t.db.query<{ days: number }>("select extract(day from valid_until - now())::int as days from public.passes");
    expect(pass!.days).toBeGreaterThanOrEqual(29);
    expect(pass!.days).toBeLessThanOrEqual(30);

    // The referrer earns 10% of the first payment: ₹10.
    const me = await (await t.app.request("/v1/referrals/me", { headers: auth(USER_B) })).json();
    expect(me).toMatchObject({ paidConversions: 1, earnings: { pending: 1000, paid: 0 }, rules: { paidPlansLive: true, firstPaymentOnly: true } });

    // A second payment (via webhook only, tab closed) extends the pass; no second referral credit.
    await t.db.query("insert into public.payments (user_id, plan, region, amount, order_id) values ($1, 'year', 'india', 60000, 'order_TestA2')", [USER_A]);
    const hook2 = JSON.stringify({ event: "order.paid", payload: { payment: { entity: { id: "pay_TestA2", order_id: "order_TestA2" } } } });
    await t.app.request("/webhooks/razorpay", { method: "POST", headers: { "x-razorpay-signature": createHmac("sha256", WEBHOOK).update(hook2).digest("hex") }, body: hook2 });
    const [pass2] = await t.db.query<{ days: number }>("select extract(day from valid_until - now())::int as days from public.passes");
    expect(pass2!.days).toBeGreaterThanOrEqual(394);
    expect((await (await t.app.request("/v1/referrals/me", { headers: auth(USER_B) })).json()).earnings.pending).toBe(1000);
  });
});

describe("payments with Lemon Squeezy (hosted checkout, every country)", () => {
  let t: Awaited<ReturnType<typeof setup>>;
  const LS_HOOK = "test_ls_webhook_789";
  beforeAll(async () => {
    t = await setup({
      PAYWALL: "true",
      FREE_KITS: "2",
      LEMONSQUEEZY_API_KEY: "test_ls_key",
      LEMONSQUEEZY_STORE_ID: "111",
      LEMONSQUEEZY_VARIANT_MONTH: "222",
      LEMONSQUEEZY_VARIANT_YEAR: "333",
      LEMONSQUEEZY_WEBHOOK_SECRET: LS_HOOK,
    });
  });
  afterAll(() => {
    vi.unstubAllGlobals();
    return t.db.close();
  });

  it("opens a checkout for any country and grants the pass from the signed order_created webhook, once", async () => {
    const abroad = await (await t.app.request("/v1/billing?country=GB", { headers: auth(USER_A) })).json();
    expect(abroad).toMatchObject({ provider: "lemonsqueezy", payable: true });

    const real = globalThis.fetch;
    let sent: { data: { attributes: { checkout_data: { custom: { ref: string } } }; relationships: { variant: { data: { id: string } } } } } | null = null;
    vi.stubGlobal("fetch", async (url: string | URL | Request, init?: RequestInit) => {
      if (String(url).startsWith("https://api.lemonsqueezy.com/v1/checkouts")) {
        sent = JSON.parse(String(init?.body));
        return new Response(JSON.stringify({ data: { attributes: { url: "https://test.lemonsqueezy.com/checkout/test-123" } } }), { status: 201 });
      }
      return real(url, init);
    });
    const res = await t.app.request("/v1/billing/order", json("POST", { ...auth(USER_A), origin: "https://hirelens-web.onrender.com" }, { plan: "year", country: "GB" }));
    expect(res.status).toBe(201);
    const order = await res.json();
    expect(order).toMatchObject({ checkoutUrl: "https://test.lemonsqueezy.com/checkout/test-123", currency: "USD", amount: 600 });
    expect(sent!.data.relationships.variant.data.id).toBe("333");
    const ref = sent!.data.attributes.checkout_data.custom.ref;
    expect(ref).toBe(order.orderId);

    const hook = JSON.stringify({ meta: { event_name: "order_created", custom_data: { ref } }, data: { id: "9001", attributes: { status: "paid" } } });
    expect((await t.app.request("/webhooks/lemonsqueezy", { method: "POST", headers: { "x-signature": "nope" }, body: hook })).status).toBe(401);
    const sig = createHmac("sha256", LS_HOOK).update(hook).digest("hex");
    expect((await t.app.request("/webhooks/lemonsqueezy", { method: "POST", headers: { "x-signature": sig }, body: hook })).status).toBe(200);
    expect((await t.app.request("/webhooks/lemonsqueezy", { method: "POST", headers: { "x-signature": sig }, body: hook })).status).toBe(200);
    const after = await (await t.app.request("/v1/billing?country=GB", { headers: auth(USER_A) })).json();
    expect(after.pass?.plan).toBe("year");
    const days = (new Date(after.pass.validUntil).getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(360);
    expect(days).toBeLessThan(370); // granted once, not twice
  });
});
