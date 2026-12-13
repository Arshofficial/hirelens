import { createHmac, timingSafeEqual } from "node:crypto";
import type { Hono } from "hono";
import type { AppEnv } from "../app.js";
import type { Deps } from "../deps.js";
import { sendWhatsApp, vicReply, vicSignups, type VicOptions } from "../services/vic.js";

/**
 * WhatsApp Cloud API webhook for Vic. Meta calls GET once to verify the URL, then POSTs each incoming message.
 * Every POST must carry Meta's signature (HMAC-SHA256 of the raw body with the app secret).
 */
export function registerWhatsApp(app: Hono<AppEnv>, deps: Deps, opts: Omit<VicOptions, "signupCap" | "dailyBudget" | "maxPerDay">) {
  const env = deps.env;
  const enabled = () => Boolean(env.WHATSAPP_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID && env.WHATSAPP_APP_SECRET && env.WHATSAPP_VERIFY_TOKEN);
  const vicOpts: VicOptions = { ...opts, signupCap: env.VIC_SIGNUP_CAP, dailyBudget: env.VIC_DAILY_TOKEN_BUDGET, maxPerDay: env.VIC_MAX_MESSAGES_PER_DAY };

  app.get("/webhooks/whatsapp", (c) => {
    if (!enabled()) return c.text("Not configured", 404);
    const q = c.req.query();
    if (q["hub.mode"] === "subscribe" && q["hub.verify_token"] === env.WHATSAPP_VERIFY_TOKEN) return c.text(q["hub.challenge"] ?? "", 200);
    return c.text("Forbidden", 403);
  });

  app.post("/webhooks/whatsapp", async (c) => {
    if (!enabled()) return c.text("Not configured", 404);
    const raw = await c.req.text();
    const sig = c.req.header("x-hub-signature-256") ?? "";
    const want = `sha256=${createHmac("sha256", env.WHATSAPP_APP_SECRET!).update(raw).digest("hex")}`;
    if (sig.length !== want.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(want))) return c.text("Bad signature", 401);

    type Msg = { from?: string; id?: string; type?: string; text?: { body?: string } };
    let body: { entry?: { changes?: { value?: { messages?: Msg[] } }[] }[] };
    try {
      body = JSON.parse(raw);
    } catch {
      return c.text("Bad JSON", 400);
    }
    const messages = (body.entry ?? []).flatMap((e) => (e.changes ?? []).flatMap((ch) => ch.value?.messages ?? []));
    for (const m of messages) {
      if (!m.from || !m.id) continue;
      try {
        const text = m.type === "text" ? (m.text?.body ?? "") : "";
        const reply = text
          ? await vicReply(deps, vicOpts, { waId: m.from, messageId: m.id, text })
          : await vicReply(deps, vicOpts, { waId: m.from, messageId: m.id, text: "(sent something that isn't text)" });
        if (reply) await sendWhatsApp(deps, m.from, reply);
      } catch (e) {
        // Never log the person's number or message.
        deps.log.warn({ err: (e as Error).message }, "vic_message_failed");
      }
    }
    return c.text("ok", 200); // status updates and anything else: acknowledged, ignored
  });

  /** Admins: how Vic is doing. No numbers or messages, just counts. */
  app.get("/v1/admin/vic", async (c) => {
    const pr = c.get("principal");
    if (!pr?.isAdmin) return c.json({ error: { code: "FORBIDDEN", message: "Admins only" } }, 403);
    const [r] = await deps.db.query<{ contacts: number; opted_out: number; active_7d: number }>(
      "select count(*)::int as contacts, count(*) filter (where opted_out)::int as opted_out, count(*) filter (where last_at > now() - interval '7 days')::int as active_7d from public.vic_contacts",
    );
    return c.json({ enabled: enabled(), contacts: r?.contacts ?? 0, optedOut: r?.opted_out ?? 0, active7d: r?.active_7d ?? 0, signups: await vicSignups(deps), cap: env.VIC_SIGNUP_CAP });
  });
}
