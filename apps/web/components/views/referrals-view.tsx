"use client";

import { useState } from "react";
import { Check, Copy, Gift } from "lucide-react";
import type { ReferralMeDto } from "@hirelens/shared";
import { ErrorState, LoadingState } from "@/components/states";
import { Button } from "@/components/ui/button";
import { useApi } from "@/lib/use-api";
import { copyText } from "@/lib/utils";

/** Invite & earn: the user's code and share link, and who joined with it. */
export function ReferralsView() {
  const { data, error, loading, reload } = useApi<ReferralMeDto>("/v1/referrals/me");
  const [copied, setCopied] = useState<"code" | "link" | null>(null);
  if (loading && !data) return <LoadingState label="Loading your code…" rows={2} />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;
  const link = `${typeof window === "undefined" ? "" : window.location.origin}/login/?mode=signup&ref=${data.code}`;
  const copy = (what: "code" | "link", text: string) =>
    copyText(text).then(() => {
      setCopied(what);
      setTimeout(() => setCopied(null), 2000);
    });

  return (
    <div className="mx-auto max-w-xl space-y-5">
      <div className="space-y-1">
        <h3 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
          <Gift className="size-5" aria-hidden="true" /> Invite &amp; earn
        </h3>
        <p className="text-muted-foreground">Share your code. People enter it when they sign up.</p>
      </div>

      <section aria-label="Your referral code" className="space-y-3 rounded-xl border bg-background/40 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="font-mono text-2xl font-semibold tracking-wider">{data.code}</span>
          <Button variant="outline" size="sm" onClick={() => void copy("code", data.code)}>
            {copied === "code" ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />} {copied === "code" ? "Copied" : "Copy code"}
          </Button>
        </div>
        <div className="flex items-center gap-2">
          <code className="min-w-0 flex-1 truncate rounded-md bg-white/5 px-2 py-1.5 text-xs text-zinc-300">{link}</code>
          <Button size="sm" onClick={() => void copy("link", link)}>
            {copied === "link" ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />} {copied === "link" ? "Copied" : "Copy link"}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">The link opens sign-up with your code already filled in.</p>
      </section>

      <dl className="grid grid-cols-3 gap-3 text-center">
        <div className="rounded-xl border bg-background/40 p-3">
          <dt className="text-xs text-muted-foreground">Signed up with your code</dt>
          <dd className="text-2xl font-bold">{data.referred}</dd>
        </div>
        <div className="rounded-xl border bg-background/40 p-3">
          <dt className="text-xs text-muted-foreground">Became paying users</dt>
          <dd className="text-2xl font-bold">{data.rules.paidPlansLive ? data.paidConversions : "—"}</dd>
        </div>
        <div className="rounded-xl border bg-background/40 p-3">
          <dt className="text-xs text-muted-foreground">Earned so far</dt>
          <dd className="text-2xl font-bold">₹{((data.earnings.pending + data.earnings.paid) / 100).toFixed(2).replace(/\.00$/, "")}</dd>
        </div>
      </dl>

      <section aria-label="How rewards work" className="space-y-1.5 text-sm text-zinc-300">
        <h4 className="font-medium text-white">How rewards work</h4>
        <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
          <li>You earn {data.rules.sharePct}% of the first payment made by each person who joined with your code.</li>
          <li>Paid out once you reach ₹{data.rules.minPayoutInr}.</li>
          <li>{data.rules.paidPlansLive ? "Paid plans are live." : "Paid plans aren't live yet, so nothing is earned yet. Sign-ups with your code are already counted."}</li>
        </ul>
      </section>

      {data.referredBy && <p className="text-xs text-muted-foreground">You joined with code {data.referredBy}.</p>}
    </div>
  );
}
