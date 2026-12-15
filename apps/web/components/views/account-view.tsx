"use client";

import { useState } from "react";
import { Loader2, Trash2 } from "lucide-react";
import { ErrorState } from "@/components/states";
import { Button } from "@/components/ui/button";
import { ApplyDetailsCard, useApplyDetails } from "@/components/apply-details";
import { PlansCard, useBilling } from "@/components/plans";
import { AiLogo } from "@/components/ai-logo";
import { ProfileSources } from "@/components/profile-sources";
import { JobSiteSignIns } from "@/components/job-site-signins";
import { Input } from "@/components/ui/input";
import { ApiError, api } from "@/lib/api";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import { ConnectorSetup } from "@/components/chat/apply-ai";
import type { ConnectorClient, ConnectorStatusDto } from "@hirelens/shared";

/** Account: who's signed in, and permanent deletion of the account and all its data. */
export function AccountView({ hasResume = true, onNeedResume }: { hasResume?: boolean; onNeedResume?: () => void }) {
  const { auth, email, signOut } = useSession();
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const matches = Boolean(email) && confirm.trim().toLowerCase() === email!.toLowerCase();

  async function remove() {
    setError(null);
    setBusy(true);
    try {
      await api(auth, "/v1/me", { method: "DELETE", body: { confirm } });
      try {
        window.localStorage.clear();
      } catch {
        /* ignore */
      }
      await signOut();
      window.location.replace("/login/?deleted=1");
    } catch (e) {
      setError(e as ApiError);
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <div className="space-y-1">
        <h3 className="text-2xl font-bold tracking-tight">Account</h3>
        <p className="text-muted-foreground">Signed in as {email ?? "—"}</p>
      </div>

      <AccountDetails />
      {hasResume && <ProfileSources />}
      <JobSiteSignIns />
      <AccountPlan />

      {hasResume ? (
        <>
          <ConnectorPanel client="chatgpt" />
          <ConnectorPanel client="claude" />
        </>
      ) : (
        <section aria-label="AI connectors" className="space-y-2 rounded-xl border border-white/10 bg-white/[0.02] p-4 opacity-80">
          <h4 className="font-medium">ChatGPT and Claude connectors</h4>
          <p className="text-sm text-muted-foreground">Add your resume first. Connectors hand your applications to ChatGPT or Claude, and applications start from your resume.</p>
          <Button size="sm" onClick={onNeedResume}>
            Add your resume
          </Button>
        </section>
      )}

      <section aria-label="Delete account" className="space-y-3 rounded-xl border border-red-500/30 bg-red-500/5 p-4">
        <h4 className="font-medium text-red-200">Delete account</h4>
        <p className="text-sm text-zinc-300">
          Permanently deletes your account and everything in it: resumes and files, saved jobs, match reports, chats, tracker and referral code. This
          can&apos;t be undone.
        </p>
        <label htmlFor="hl-delete-confirm" className="block text-sm text-zinc-300">
          Type your email to confirm
        </label>
        <Input id="hl-delete-confirm" autoComplete="off" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder={email ?? ""} />
        <Button variant="destructive" disabled={!matches || busy} aria-busy={busy} onClick={() => void remove()}>
          {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Trash2 aria-hidden="true" />} Delete my account
        </Button>
        {error && <ErrorState error={error} />}
      </section>
    </div>
  );
}

/** Hirelens AI connector links, one per AI app: status, new link (replaces the old one), disconnect. */
function ConnectorPanel({ client }: { client: ConnectorClient }) {
  const { auth } = useSession();
  const { data, reload } = useApi<ConnectorStatusDto>("/v1/connector");
  const [editing, setEditing] = useState(false);
  const name = client === "chatgpt" ? "ChatGPT" : "Claude";
  const link = data?.clients?.[client] ?? (client === "claude" ? data : undefined);
  return (
    <section aria-label={`${name} connector`} className="space-y-3 rounded-xl border bg-background/40 p-4">
      <h4 className="flex items-center gap-2 font-medium">
        <AiLogo id={client === "chatgpt" ? "openai" : "anthropic"} />
        {name} connector
      </h4>
      <p className="text-sm text-muted-foreground">
        {client === "chatgpt"
          ? "ChatGPT reads the jobs you queue with Apply with AI, helps you through the employer's form, and marks them applied here. It asks before every change. Needs ChatGPT Plus or Pro on the web."
          : "Claude reads the jobs you queue with Apply with AI, helps you through the employer's form, and marks them applied here. Works on Claude's free plan; form filling in your browser needs a paid plan."}
      </p>
      {link?.connected && !editing ? (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-emerald-300">Connected</span>
          <span className="text-muted-foreground">· last used {link.lastUsedAt ? new Date(link.lastUsedAt).toLocaleString() : "never"}</span>
          <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
            New link
          </Button>
          <Button size="sm" variant="ghost" onClick={() => void api(auth, `/v1/connector?client=${client}`, { method: "DELETE" }).then(reload)}>
            Disconnect
          </Button>
        </div>
      ) : (
        <ConnectorSetup
          client={client}
          connected={Boolean(link?.connected)}
          onDone={() => {
            setEditing(false);
            reload();
          }}
        />
      )}
    </section>
  );
}

/** Plan and pass: shown once paid plans are live (or a pass exists). */
function AccountPlan() {
  const [billing, reload] = useBilling();
  if (!billing || (!billing.paywall && !billing.pass)) return null;
  return <PlansCard billing={billing} onPaid={reload} />;
}

function AccountDetails() {
  const [details, setDetails] = useApplyDetails();
  return <ApplyDetailsCard details={details} onSaved={setDetails} compact />;
}
