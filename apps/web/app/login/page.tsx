"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";
import { PasswordInput, passwordProblem } from "@/components/password-input";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useSession } from "@/lib/session";
import { supabase } from "@/lib/supabase";

type Mode = "signin" | "signup" | "forgot";

const COPY: Record<Mode, { title: string; cta: string }> = {
  signin: { title: "Welcome back", cta: "Sign in" },
  signup: { title: "Create your account", cta: "Create account" },
  forgot: { title: "Reset your password", cta: "Email me a reset link" },
};

function friendly(message: string): string {
  if (/invalid login credentials/i.test(message)) return "Email or password is incorrect.";
  if (/email not confirmed/i.test(message)) return "Confirm your email first — check your inbox for the link.";
  if (/already registered|already exists/i.test(message)) return "An account with this email already exists. Sign in instead.";
  if (/rate limit|too many/i.test(message)) return "Too many attempts. Wait a minute and try again.";
  return message;
}

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const { auth, ready, setDemo, devSignIn } = useSession();
  const [mode, setMode] = useState<Mode>((params.get("mode") as Mode) ?? "signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const sb = supabase();
  const devAuth = process.env.NEXT_PUBLIC_DEV_AUTH === "true";
  const origin = typeof window === "undefined" ? "" : window.location.origin;

  useEffect(() => {
    if (ready && auth.token) router.replace("/");
  }, [ready, auth.token, router]);

  function switchMode(m: Mode) {
    setMode(m);
    setError(null);
    setNotice(null);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (devAuth && !sb) {
      devSignIn(email);
      return;
    }
    if (!sb) return;
    if (mode === "signup") {
      const problem = passwordProblem(password);
      if (problem) return setError(problem);
      if (password !== confirm) return setError("Passwords don't match.");
    }
    setBusy(true);
    try {
      if (mode === "signin") {
        const { error: err } = await sb.auth.signInWithPassword({ email, password });
        if (err) throw err;
        router.replace("/");
      } else if (mode === "signup") {
        const { data, error: err } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: `${origin}/auth/callback/` } });
        if (err) throw err;
        // Supabase returns a user with no identities when the email is already registered.
        if (data.user && data.user.identities?.length === 0) throw new Error("already registered");
        if (data.session) router.replace("/");
        else {
          setNotice(`We sent a confirmation link to ${email}. Open it to finish creating your account.`);
          setPassword("");
          setConfirm("");
        }
      } else {
        const { error: err } = await sb.auth.resetPasswordForEmail(email, { redirectTo: `${origin}/auth/reset/` });
        if (err) throw err;
        setNotice(`If an account exists for ${email}, a reset link is on its way.`);
      }
    } catch (err) {
      setError(friendly((err as Error).message));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main id="main" className="relative flex min-h-dvh items-center justify-center overflow-hidden px-4">
      <div className="hl-ambient" aria-hidden="true" />
      <div className="hl-rim relative z-10 w-full max-w-sm rounded-2xl">
        <div className="space-y-5 rounded-2xl bg-card p-6">
          <div className="space-y-1">
            <span className="text-sm font-medium text-zinc-400">HireLens</span>
            <h1 className="text-2xl font-semibold tracking-tight">{COPY[mode].title}</h1>
          </div>

          {!sb && !devAuth && (
            <Alert variant="warning">
              <AlertDescription>Sign-in isn&apos;t configured on this deployment. You can still explore the demo.</AlertDescription>
            </Alert>
          )}

          {mode !== "forgot" && sb && (
            <div role="tablist" aria-label="Account" className="grid grid-cols-2 rounded-lg bg-white/5 p-1 text-sm">
              {(["signin", "signup"] as const).map((m) => (
                <button
                  key={m}
                  role="tab"
                  aria-selected={mode === m}
                  onClick={() => switchMode(m)}
                  className={`rounded-md py-1.5 ${mode === m ? "bg-white/10 font-medium text-white" : "text-zinc-400 hover:text-white"}`}
                >
                  {m === "signin" ? "Sign in" : "Sign up"}
                </button>
              ))}
            </div>
          )}

          {(sb || devAuth) && (
            <form onSubmit={submit} className="space-y-3" noValidate={false}>
              <div className="space-y-1.5">
                <Label htmlFor="email">Email</Label>
                <Input id="email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
              </div>
              {sb && mode !== "forgot" && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="password">Password</Label>
                    {mode === "signin" && (
                      <button type="button" onClick={() => switchMode("forgot")} className="text-xs text-zinc-400 underline-offset-2 hover:text-white hover:underline">
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <PasswordInput
                    id="password"
                    required
                    minLength={8}
                    autoComplete={mode === "signup" ? "new-password" : "current-password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    aria-describedby={mode === "signup" ? "pw-help" : undefined}
                  />
                  {mode === "signup" && (
                    <p id="pw-help" className="text-xs text-zinc-400">
                      At least 8 characters, with letters and a number.
                    </p>
                  )}
                </div>
              )}
              {sb && mode === "signup" && (
                <div className="space-y-1.5">
                  <Label htmlFor="confirm">Confirm password</Label>
                  <PasswordInput id="confirm" required autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
                </div>
              )}
              <div aria-live="polite" className="text-sm">
                {error && <p className="text-red-300">{error}</p>}
                {notice && <p className="text-emerald-300">{notice}</p>}
              </div>
              <Button type="submit" className="w-full" disabled={busy}>
                {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
                {devAuth && !sb ? "Sign in (dev)" : COPY[mode].cta}
              </Button>
            </form>
          )}

          {sb && mode !== "forgot" && (
            <>
              <div className="flex items-center gap-3 text-xs text-zinc-500">
                <span className="h-px flex-1 bg-white/10" /> or <span className="h-px flex-1 bg-white/10" />
              </div>
              <Button
                variant="outline"
                className="w-full"
                onClick={() => sb.auth.signInWithOAuth({ provider: "google", options: { redirectTo: `${origin}/auth/callback/` } })}
              >
                Continue with Google
              </Button>
            </>
          )}

          <div className="flex items-center justify-between border-t border-white/10 pt-4 text-sm">
            {mode === "forgot" ? (
              <button className="text-zinc-300 underline-offset-2 hover:underline" onClick={() => switchMode("signin")}>
                Back to sign in
              </button>
            ) : (
              <Link href="/" className="text-zinc-300 underline-offset-2 hover:underline">
                Back
              </Link>
            )}
            <button
              className="text-zinc-300 underline-offset-2 hover:underline"
              onClick={() => {
                setDemo(true);
                router.push("/");
              }}
            >
              Try the demo instead
            </button>
          </div>
        </div>
      </div>
    </main>
  );
}

export default function Login() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}
