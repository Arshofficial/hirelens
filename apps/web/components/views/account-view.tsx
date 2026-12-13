"use client";

import { useState } from "react";
import { Loader2, Trash2 } from "lucide-react";
import { ErrorState } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiError, api } from "@/lib/api";
import { useSession } from "@/lib/session";

/** Account: who's signed in, and permanent deletion of the account and all its data. */
export function AccountView() {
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
