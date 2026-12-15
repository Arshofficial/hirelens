"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { PasswordInput, passwordProblem } from "@/components/password-input";
import { ErrorState, LoadingState } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { supabase } from "@/lib/supabase";

/** Landing page for the password-reset email: the link signs the user in, then they set a new password. */
export default function ResetPassword() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [linkError, setLinkError] = useState<Error | null>(null);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    const sb = supabase();
    if (!sb) return setLinkError(new Error("Sign-in isn't configured"));
    const urlError = new URLSearchParams(window.location.search).get("error_description");
    if (urlError) return setLinkError(new Error(urlError));
    sb.auth.getSession().then(({ data }) => (data.session ? setReady(true) : setLinkError(new Error("This reset link has expired or was already used. Request a new one."))));
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const problem = passwordProblem(password);
    if (problem) return setError(problem);
    if (password !== confirm) return setError("Passwords don't match.");
    setBusy(true);
    const { error: err } = await supabase()!.auth.updateUser({ password });
    setBusy(false);
    if (err) return setError(err.message);
    setDone(true);
    setTimeout(() => router.replace("/"), 1200);
  }

  return (
    <main id="main" className="relative flex min-h-dvh items-center justify-center px-4">
      <div className="hl-ambient" aria-hidden="true" />
      <div className="hl-rim relative z-10 w-full max-w-sm rounded-2xl [--hl-r:16px]">
        <div className="space-y-5 rounded-2xl bg-card p-6">
          <h1 className="text-2xl font-semibold tracking-tight">Set a new password</h1>
          {linkError ? (
            <ErrorState error={linkError} onRetry={() => router.replace("/login/?mode=forgot")} />
          ) : !ready ? (
            <LoadingState label="Checking your reset link…" rows={1} />
          ) : done ? (
            <p role="status" className="text-emerald-300">
              Password updated. Taking you to Hirelens AI…
            </p>
          ) : (
            <form onSubmit={submit} className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="new-password">New password</Label>
                <PasswordInput id="new-password" required minLength={8} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="confirm-password">Confirm new password</Label>
                <PasswordInput id="confirm-password" required autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
              </div>
              <div aria-live="polite" className="text-sm text-red-300">
                {error}
              </div>
              <Button type="submit" className="w-full" disabled={busy}>
                {busy && <Loader2 className="animate-spin" aria-hidden="true" />} Update password
              </Button>
            </form>
          )}
        </div>
      </div>
    </main>
  );
}
