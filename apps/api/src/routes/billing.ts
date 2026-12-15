import { createHmac, timingSafeEqual } from "node:crypto";
import type { Hono } from "hono";
import {
  BillingOrderInput,
  BillingVerifyInput,
  NOMINAL,
  PLAN_DAYS,
  PRICES,
  REFERRAL_SHARE,
  regionFor,
  type BillingDto,
  type BillingOrderDto,
  type PlanId,
} from "@hirelens/shared";
import type { AppEnv } from "../app.js";
import type { Deps } from "../deps.js";
import type { Queryable } from "../db/index.js";
import { AppError } from "../lib/errors.js";
import { parse } from "../lib/validate.js";

/**
 * Payments: one-time passes (a month or a year) through Razorpay Checkout.
 * 1. POST /v1/billing/order creates a Razorpay order for the plan and the person's region.
 * 2. Checkout runs in the browser; POST /v1/billing/verify checks Razorpay's signature and grants the pass.
 * 3. Razorpay's webhook (payment.captured / order.paid) grants it too, so a closed tab never loses a payment.
 * Granting is idempotent: a payment moves from 'created' to 'paid' once.
 */

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const hmac = (secret: string, data: string) => createHmac("sha256", secret).update(data).digest("hex");

/** The person's pass, if any, and how many free kits they have used. */
export async function entitlement(db: Queryable, userId: string) {
  const [pass] = await db.query<{ plan: PlanId; valid_until: Date }>("select plan, valid_until from public.passes where user_id = $1 and valid_until > now()", [userId]);
  const [{ n } = { n: 0 }] = await db.query<{ n: number }>("select count(*)::int as n from public.applications where user_id = $1 and via = 'ai'", [userId]);
  return { pass: pass ? { plan: pass.plan, validUntil: new Date(pass.valid_until).toISOString() } : null, kitsUsed: n };
}

/** Throws PAYMENT_REQUIRED when the free kits are used up and there's no pass (only when the paywall is on). */
export async function requireKitAllowance(deps: Deps, q: Queryable, userId: string, isAdmin: boolean) {
  if (!deps.env.PAYWALL || isAdmin) return;
  const e = await entitlement(q, userId); // same transaction as the caller (one connection in tests)
  if (e.pass || e.kitsUsed < deps.env.FREE_KITS) return;
  throw new AppError("PAYMENT_REQUIRED", `You've used your ${deps.env.FREE_KITS} free application kits. Get a pass to keep applying with Hirelens AI.`, {
    freeKits: deps.env.FREE_KITS,
    kitsUsed: e.kitsUsed,
  });
}

/** Marks a payment paid (once), extends the person's pass, and credits their referrer on a first payment. */
export async function markPaid(db: Queryable, orderId: string, paymentId: string) {
  const [pay] = await db.query<{ id: string; user_id: string; plan: PlanId; amount: number }>(
    `update public.payments set status = 'paid', payment_id = $2, paid_at = now()
      where order_id = $1 and status <> 'paid' returning id, user_id, plan, amount`,
    [orderId, paymentId],
  );
  if (!pay) return false; // already granted, or not our order
  await db.query(
    `insert into public.passes (user_id, plan, valid_until, updated_at) values ($1, $2, now() + make_interval(days => $3), now())
     on conflict (user_id) do update set plan = excluded.plan, updated_at = now(),
       valid_until = greatest(public.passes.valid_until, now()) + make_interval(days => $3)`,
    [pay.user_id, pay.plan, PLAN_DAYS[pay.plan]],
  );
  const [{ n } = { n: 0 }] = await db.query<{ n: number }>("select count(*)::int as n from public.payments where user_id = $1 and status = 'paid'", [pay.user_id]);
  if (n === 1) {
    await db.query(
      `insert into public.referral_earnings (referrer_user_id, referred_user_id, payment_id, amount)
       select r.referrer_user_id, r.referred_user_id, $2, $3 from public.referrals r where r.referred_user_id = $1
       on conflict (referred_user_id) do nothing`,
      [pay.user_id, pay.id, Math.round(pay.amount * REFERRAL_SHARE)],
    );
  }
  return true;
}

export function registerBilling(app: Hono<AppEnv>, deps: Deps) {
  const env = deps.env;
  const lemon = () =>
    Boolean(env.LEMONSQUEEZY_API_KEY && env.LEMONSQUEEZY_STORE_ID && env.LEMONSQUEEZY_VARIANT_MONTH && env.LEMONSQUEEZY_VARIANT_YEAR && env.LEMONSQUEEZY_WEBHOOK_SECRET);
  const razor = () => Boolean(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET);
  const configured = () => lemon() || razor();
  const provider = () => (lemon() ? "lemonsqueezy" : razor() ? "razorpay" : null);
  const payable = (region: "india" | "intl") => lemon() || (razor() && (region === "india" || env.INTL_PAYMENTS));
  const countryOf = (c: { req: { header: (n: string) => string | undefined } }, given?: string) => given || c.req.header("x-home-country") || null;

  app.get("/v1/billing", async (c) => {
    const pr = c.get("principal")!;
    const region = regionFor(countryOf(c, c.req.query("country")));
    const e = await entitlement(deps.db, pr.userId);
    const out: BillingDto = {
      paywall: env.PAYWALL && !pr.isAdmin,
      freeKits: env.FREE_KITS,
      kitsUsed: e.kitsUsed,
      pass: e.pass,
      region,
      prices: PRICES[region],
      currency: "INR",
      payable: payable(region),
      configured: configured(),
      provider: provider(),
    };
    return c.json(out);
  });

  app.post("/v1/billing/order", async (c) => {
    const pr = c.get("principal")!;
    if (pr.demo) throw new AppError("DEMO_READ_ONLY", "Sign in to buy a pass");
    const body = parse(BillingOrderInput, await c.req.json().catch(() => ({})));
    const region = regionFor(countryOf(c, body.country));
    if (!configured()) throw new AppError("CONFLICT", "Payments aren't set up yet. Try again soon.");
    if (!payable(region)) throw new AppError("CONFLICT", "Payments from outside India are coming soon.");
    if (lemon()) return c.json(await lemonCheckout(pr.userId, pr.email, body.plan, region, c.req.header("origin")), 201);
    const amount = PRICES[region][body.plan];
    const res = await fetch("https://api.razorpay.com/v1/orders", {
      method: "POST",
      headers: { authorization: `Basic ${Buffer.from(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`).toString("base64")}`, "content-type": "application/json" },
      body: JSON.stringify({ amount, currency: "INR", receipt: `hl_${Date.now().toString(36)}`, notes: { plan: body.plan, region } }),
      signal: AbortSignal.timeout(15_000),
    }).catch(() => null);
    const order = res?.ok ? ((await res.json()) as { id?: string }) : null;
    if (!order?.id) {
      deps.log.warn({ status: res?.status }, "razorpay_order_failed");
      throw new AppError("UPSTREAM_ERROR", "Couldn't start the payment. Try again in a minute.");
    }
    await deps.db.query("insert into public.payments (user_id, plan, region, amount, currency, order_id) values ($1,$2,$3,$4,'INR',$5)", [
      pr.userId,
      body.plan,
      region,
      amount,
      order.id,
    ]);
    const out: BillingOrderDto = { orderId: order.id, amount, currency: "INR", keyId: env.RAZORPAY_KEY_ID!, plan: body.plan, email: pr.email };
    return c.json(out, 201);
  });

  app.post("/v1/billing/verify", async (c) => {
    const pr = c.get("principal")!;
    const body = parse(BillingVerifyInput, await c.req.json().catch(() => ({})));
    if (!configured()) throw new AppError("CONFLICT", "Payments aren't set up yet.");
    if (!same(hmac(env.RAZORPAY_KEY_SECRET!, `${body.orderId}|${body.paymentId}`), body.signature))
      throw new AppError("BAD_REQUEST", "The payment couldn't be verified. If money left your account, it will be refunded or your pass added shortly.");
    const [own] = await deps.db.query("select 1 from public.payments where order_id = $1 and user_id = $2", [body.orderId, pr.userId]);
    if (!own) throw new AppError("NOT_FOUND", "Payment not found");
    await markPaid(deps.db, body.orderId, body.paymentId);
    const e = await entitlement(deps.db, pr.userId);
    return c.json({ pass: e.pass });
  });

  /**
   * Lemon Squeezy: record a pending payment under our own reference, then create a hosted checkout carrying that
   * reference (custom data). The order_created webhook grants the pass. Amounts are the plan's nominal price in cents.
   */
  async function lemonCheckout(userId: string, email: string | null, plan: PlanId, region: "india" | "intl", origin?: string): Promise<BillingOrderDto> {
    const ref = `ls_${crypto.randomUUID()}`;
    const amount = NOMINAL[plan] * 100;
    const back = /^https:\/\/[\w.-]+(:\d+)?$/.test(origin ?? "") ? `${origin}/?paid=1` : undefined;
    const res = await fetch("https://api.lemonsqueezy.com/v1/checkouts", {
      method: "POST",
      headers: { authorization: `Bearer ${env.LEMONSQUEEZY_API_KEY}`, accept: "application/vnd.api+json", "content-type": "application/vnd.api+json" },
      body: JSON.stringify({
        data: {
          type: "checkouts",
          attributes: {
            checkout_data: { email: email ?? undefined, custom: { ref, user_id: userId, plan } },
            product_options: back ? { redirect_url: back } : {},
          },
          relationships: {
            store: { data: { type: "stores", id: env.LEMONSQUEEZY_STORE_ID } },
            variant: { data: { type: "variants", id: plan === "year" ? env.LEMONSQUEEZY_VARIANT_YEAR : env.LEMONSQUEEZY_VARIANT_MONTH } },
          },
        },
      }),
      signal: AbortSignal.timeout(15_000),
    }).catch(() => null);
    const json = res?.ok ? ((await res.json()) as { data?: { attributes?: { url?: string } } }) : null;
    const url = json?.data?.attributes?.url;
    if (!url) {
      deps.log.warn({ status: res?.status }, "lemonsqueezy_checkout_failed");
      throw new AppError("UPSTREAM_ERROR", "Couldn't start the payment. Try again in a minute.");
    }
    await deps.db.query("insert into public.payments (user_id, plan, region, amount, currency, order_id) values ($1,$2,$3,$4,'USD',$5)", [userId, plan, region, amount, ref]);
    return { orderId: ref, amount, currency: "USD", keyId: "", plan, email, checkoutUrl: url };
  }

  // Lemon Squeezy → Hirelens AI: an order was paid. Signed with the webhook secret (X-Signature, HMAC-SHA256 of the raw body).
  app.post("/webhooks/lemonsqueezy", async (c) => {
    if (!env.LEMONSQUEEZY_WEBHOOK_SECRET) return c.text("Not configured", 404);
    const raw = await c.req.text();
    if (!same(hmac(env.LEMONSQUEEZY_WEBHOOK_SECRET, raw), c.req.header("x-signature") ?? "")) return c.text("Bad signature", 401);
    let body: { meta?: { event_name?: string; custom_data?: { ref?: string } }; data?: { id?: string; attributes?: { status?: string } } };
    try {
      body = JSON.parse(raw);
    } catch {
      return c.text("Bad JSON", 400);
    }
    const ref = body.meta?.custom_data?.ref;
    if (ref && body.data?.id) {
      if (body.meta?.event_name === "order_created" && body.data.attributes?.status === "paid") await markPaid(deps.db, ref, `ls_order_${body.data.id}`);
      if (body.meta?.event_name === "order_refunded") deps.log.warn({ ref }, "lemonsqueezy_refund");
    }
    return c.text("ok", 200);
  });

  // Razorpay → Hirelens AI: a payment captured even if the person closed the tab before /verify.
  app.post("/webhooks/razorpay", async (c) => {
    if (!env.RAZORPAY_WEBHOOK_SECRET) return c.text("Not configured", 404);
    const raw = await c.req.text();
    if (!same(hmac(env.RAZORPAY_WEBHOOK_SECRET, raw), c.req.header("x-razorpay-signature") ?? "")) return c.text("Bad signature", 401);
    let body: { event?: string; payload?: { payment?: { entity?: { id?: string; order_id?: string; status?: string } } } };
    try {
      body = JSON.parse(raw);
    } catch {
      return c.text("Bad JSON", 400);
    }
    const p = body.payload?.payment?.entity;
    if ((body.event === "payment.captured" || body.event === "order.paid") && p?.id && p.order_id) await markPaid(deps.db, p.order_id, p.id);
    if (body.event === "payment.failed" && p?.order_id) await deps.db.query("update public.payments set status = 'failed' where order_id = $1 and status = 'created'", [p.order_id]);
    return c.text("ok", 200);
  });
}
