"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Loader2, Sparkles } from "lucide-react";
import { NOMINAL, displayCurrency, type BillingDto, type BillingOrderDto, type PlanId } from "@hirelens/shared";
import { Button } from "@/components/ui/button";
import { ApiError, api } from "@/lib/api";
import { useSession } from "@/lib/session";
import { viewerCountry } from "@/lib/plus-price";
import { cn } from "@/lib/utils";

const inr = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
/** Headline price: 1 / 6 in the person's own currency (₹ amounts in India). */
function headline(plan: PlanId, paise: number, country: string | null): { big: string; note: string } {
  const cur = displayCurrency(country);
  if (cur === "INR") return { big: inr(paise), note: "" };
  const big = new Intl.NumberFormat(undefined, { style: "currency", currency: cur, maximumFractionDigits: 0 }).format(NOMINAL[plan]);
  return { big, note: `Charged as ${inr(paise)} for now` };
}

/** The person's plan: free kits left, pass, prices for where they are. */
export function useBilling() {
  const { auth } = useSession();
  const [billing, setBilling] = useState<BillingDto | null>(null);
  const reload = useCallback(() => {
    const country = viewerCountry();
    api<BillingDto>(auth, `/v1/billing${country ? `?country=${encodeURIComponent(country)}` : ""}`)
      .then(setBilling)
      .catch(() => setBilling(null));
  }, [auth]);
  useEffect(reload, [reload]);
  return [billing, reload] as const;
}

type RazorpayCtor = new (o: Record<string, unknown>) => { open: () => void; on: (e: string, f: (r: unknown) => void) => void };
function loadCheckout(): Promise<RazorpayCtor> {
  const w = window as unknown as { Razorpay?: RazorpayCtor };
  if (w.Razorpay) return Promise.resolve(w.Razorpay);
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.onload = () => (w.Razorpay ? resolve(w.Razorpay) : reject(new Error("Payment window didn't load")));
    s.onerror = () => reject(new Error("Couldn't load the payment window. Check your connection."));
    document.head.appendChild(s);
  });
}

/**
 * Razorpay's window is an ordinary page layer, and a modal <dialog> sits in the browser's top layer above
 * everything, so the payment window would open hidden behind it. While paying, open modals become non-modal
 * (same place, same content); afterwards they're modal again.
 */
function lowerModals(): () => void {
  const lowered = [...document.querySelectorAll<HTMLDialogElement>("dialog[open]")].filter((d) => d.matches(":modal"));
  for (const d of lowered) {
    d.dataset.paying = "1";
    d.close();
    d.show();
  }
  return () => {
    for (const d of lowered) {
      if (d.open) d.close();
      d.showModal();
      setTimeout(() => delete d.dataset.paying, 100); // after the queued "close" event from d.close()
    }
  };
}

/**
 * Plans and paying: free kits left, the current pass, and the two passes (a month or a year) with Razorpay Checkout.
 * One-time payments, no auto-renew. `onPaid` runs once the pass is active.
 */
export function PlansCard({ billing, onPaid, reason }: { billing: BillingDto | null; onPaid: () => void; reason?: string }) {
  const { auth } = useSession();
  const [busy, setBusy] = useState<PlanId | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const country = viewerCountry();
  if (!billing) return null;
  const left = Math.max(0, billing.freeKits - billing.kitsUsed);

  async function buy(plan: PlanId) {
    setBusy(plan);
    setError(null);
    try {
      const order = await api<BillingOrderDto>(auth, "/v1/billing/order", { method: "POST", body: { plan, country: country ?? undefined } });
      // Lemon Squeezy: its own secure checkout page; the pass is added by its webhook when the payment completes.
      if (order.checkoutUrl) {
        window.location.assign(order.checkoutUrl);
        return;
      }
      const Razorpay = await loadCheckout();
      const restore = lowerModals();
      await new Promise<void>((resolve, reject) => {
        const rz = new Razorpay({
          key: order.keyId,
          order_id: order.orderId,
          amount: order.amount,
          currency: order.currency,
          name: "Hirelens AI",
          description: plan === "year" ? "Hirelens AI pass · 1 year" : "Hirelens AI pass · 1 month",
          prefill: order.email ? { email: order.email } : {},
          theme: { color: "#7c3aed" },
          modal: { ondismiss: () => reject(new Error("dismissed")) },
          retry: { enabled: true },
          handler: (r: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) => {
            api(auth, "/v1/billing/verify", { method: "POST", body: { orderId: r.razorpay_order_id, paymentId: r.razorpay_payment_id, signature: r.razorpay_signature } })
              .then(() => resolve())
              .catch(reject);
          },
        });
        // A failed attempt (cancelled, bank page closed) leaves Razorpay's window open to try again: keep waiting.
        // Only closing the window ends it; a later success still lands in the handler (and the webhook).
        rz.on("payment.failed", () => setError("That attempt didn't go through. Try again in the payment window; no money was taken for it."));
        rz.open();
      }).finally(restore);
      setError(null);
      setDone(true);
      onPaid();
    } catch (e) {
      const msg = e instanceof ApiError ? e.message : (e as Error).message;
      if (msg !== "dismissed") setError(msg);
    } finally {
      setBusy(null);
    }
  }

  return (
    <section aria-label="Hirelens AI plans" className="space-y-3 rounded-xl border border-violet-400/30 bg-violet-500/[0.06] p-4 text-left">
      <div className="flex items-start gap-2">
        <Sparkles className="mt-0.5 size-4 shrink-0 text-violet-300" aria-hidden="true" />
        <div>
          <p className="font-medium">{billing.pass ? "Your Hirelens AI pass is active" : reason ?? "Keep applying with Hirelens AI"}</p>
          <p className="text-xs text-zinc-400">
            {billing.pass
              ? `${billing.pass.plan === "year" ? "Yearly" : "Monthly"} pass, valid until ${new Date(billing.pass.validUntil).toLocaleDateString()}.`
              : `${left} of ${billing.freeKits} free application kits left. A pass gives unlimited kits: Hirelens AI resume, cover note and answers for every job, on any job site.`}
          </p>
        </div>
      </div>
      {done && (
        <p className="flex items-center gap-1.5 text-sm text-emerald-300">
          <Check className="size-4" aria-hidden="true" /> Payment received. Your pass is active.
        </p>
      )}
      <div className="grid gap-2 sm:grid-cols-2">
        {(["month", "year"] as const).map((plan) => (
          <div key={plan} className={cn("space-y-2 rounded-lg border p-3", plan === "year" ? "border-violet-400/40" : "border-white/10")}>
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-sm font-medium">{plan === "year" ? "1 year" : "1 month"}</span>
              {plan === "year" && <span className="rounded-full bg-violet-500/20 px-2 py-0.5 text-[11px] text-violet-200">Half price</span>}
            </div>
            <p>
              <span className="text-2xl font-semibold">{headline(plan, billing.prices[plan], country).big}</span>
              <span className="text-xs text-zinc-400"> {plan === "year" ? "/ year" : "/ month"}</span>
            </p>
            {headline(plan, billing.prices[plan], country).note && <p className="text-xs text-zinc-500">{headline(plan, billing.prices[plan], country).note}</p>}
            <Button size="sm" className="w-full" variant={plan === "year" ? "default" : "outline"} disabled={!billing.payable || busy !== null} onClick={() => void buy(plan)}>
              {busy === plan ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
              {billing.payable ? (billing.pass ? "Extend" : "Get pass") : billing.configured ? "Coming soon here" : "Coming soon"}
            </Button>
          </div>
        ))}
      </div>
      <p className="text-[11px] text-zinc-500">One-time payment, no auto-renew. Paid securely through Razorpay (UPI, cards, net banking).</p>
      {error && <p className="text-xs text-red-300">{error}</p>}
    </section>
  );
}
