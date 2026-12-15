"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { LANDING_URL } from "@/lib/landing";
import { nativeApplyBrowser } from "@/lib/native";
import { useRouter, useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";
import { PasswordInput, passwordProblem } from "@/components/password-input";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { normalizeReferralCode } from "@hirelens/shared";
import { BrandMark } from "@/components/brand-mark";
import { checkReferral, rememberSignupSource, setPendingReferral } from "@/lib/referral";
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
  if (/password/i.test(message) && /(short|weak|least|characters)/i.test(message)) return message;
  // Anything else (timeouts, HTTP 5xx, "Database error…") is on our side: never show raw server text.
  if (/fetch|network|load failed/i.test(message)) return "Can't reach Hirelens AI right now. Check your connection and try again.";
  return "Sign-in is taking a break on our side. Give it a minute and try again — your account is safe.";
}

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const { auth, ready, devSignIn } = useSession();
  const [mode, setMode] = useState<Mode>((params.get("mode") as Mode) ?? (params.get("ref") ? "signup" : "signin"));
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(params.get("deleted") ? "Your account and all its data were deleted." : null);
  // Referral code: from a shared link (?ref=) or typed. Checked live so a typo doesn't lose the referrer their credit.
  const [ref, setRef] = useState(params.get("ref") ?? "");
  // Came from a tracked link (e.g. Vic's WhatsApp link): remember it for the new account.
  useEffect(() => rememberSignupSource(params.get("src")), [params]);
  const [refState, setRefState] = useState<"idle" | "checking" | "valid" | "invalid">("idle");
  const sb = supabase();
  const devAuth = process.env.NEXT_PUBLIC_DEV_AUTH === "true";
  const origin = typeof window === "undefined" ? "" : window.location.origin;

  useEffect(() => {
    if (ready && auth.token) router.replace("/");
  }, [ready, auth.token, router]);

  useEffect(() => {
    if (!ref.trim()) return setRefState("idle");
    if (!normalizeReferralCode(ref)) return setRefState("invalid");
    setRefState("checking");
    const t = setTimeout(() => {
      checkReferral(ref)
        .then((r) => setRefState(r.valid ? "valid" : "invalid"))
        .catch(() => setRefState("idle"));
    }, 350);
    return () => clearTimeout(t);
  }, [ref]);
  const showRef = mode === "signup" || (devAuth && !sb);

  function switchMode(m: Mode) {
    setMode(m);
    setError(null);
    setNotice(null);
  }

  const googleOn = process.env.NEXT_PUBLIC_GOOGLE_SIGNIN === "true";
  /** Fallback: Google sign-in through Supabase's redirect (Google then names the Supabase domain, not Hirelens AI). */
  async function google() {
    if (!sb) return;
    if (ref.trim() && refState === "valid") setPendingReferral(normalizeReferralCode(ref));
    setBusy(true);
    setError(null);
    const { error: err } = await sb.auth.signInWithOAuth({ provider: "google", options: { redirectTo: `${origin}/auth/callback/` } });
    if (err) {
      setError(friendly(err.message));
      setBusy(false);
    }
  }
  const [inApp, setInApp] = useState(false);
  useEffect(() => setInApp(Boolean(nativeApplyBrowser())), []);
  async function googleInApp() {
    const browser = nativeApplyBrowser();
    if (!sb || !browser) return;
    if (ref.trim() && refState === "valid") setPendingReferral(normalizeReferralCode(ref));
    setBusy(true);
    setError(null);
    const { data, error: err } = await sb.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: "com.hirelens.app://auth/callback", skipBrowserRedirect: true },
    });
    if (err || !data?.url) {
      setError(friendly(err?.message ?? "Couldn't start Google sign-in"));
      setBusy(false);
      return;
    }
    if (!browser.openExternal) {
      setError("Update the Hirelens AI app to sign in with Google, or use your email and password.");
      setBusy(false);
      return;
    }
    try {
      await browser.openExternal({ url: data.url });
    } catch {
      setError("Update the Hirelens AI app to sign in with Google, or use your email and password.");
    }
    setBusy(false); // the app comes back to /auth/callback/ once Google is done
  }
  // Google's own button (Google Identity Services): the sign-in happens on this page, so Google shows the
  // Hirelens AI app and this site's address instead of the database's. The ID token is handed to Supabase.
  const gsiBox = useRef<HTMLDivElement>(null);
  const [gsi, setGsi] = useState<"loading" | "ready" | "failed">("loading");
  const refOk = useRef<string | null>(null);
  refOk.current = ref.trim() && refState === "valid" ? normalizeReferralCode(ref) : null;
  useEffect(() => {
    if (!googleOn || !sb || mode === "forgot" || nativeApplyBrowser()) return;
    const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID || GOOGLE_CLIENT_ID;
    let cancelled = false;
    (async () => {
      try {
        const g = await loadGsi();
        const raw = crypto.getRandomValues(new Uint8Array(16)).reduce((t, b) => t + b.toString(16).padStart(2, "0"), "");
        const hashed = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw)))].map((b) => b.toString(16).padStart(2, "0")).join("");
        if (cancelled || !gsiBox.current) return;
        g.initialize({
          client_id: clientId,
          nonce: hashed,
          use_fedcm_for_prompt: true,
          callback: async (r: { credential: string }) => {
            if (refOk.current) setPendingReferral(refOk.current);
            setBusy(true);
            setError(null);
            const { error: err } = await sb.auth.signInWithIdToken({ provider: "google", token: r.credential, nonce: raw });
            if (err) {
              setError(friendly(err.message));
              setBusy(false);
              return;
            }
            router.replace("/");
          },
        });
        gsiBox.current.innerHTML = "";
        g.renderButton(gsiBox.current, { theme: "filled_black", size: "large", text: "continue_with", shape: "rectangular", width: Math.min(400, gsiBox.current.offsetWidth || 320) });
        setGsi("ready");
      } catch {
        if (!cancelled) setGsi("failed");
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- set up once per screen
  }, [googleOn, mode]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (showRef && ref.trim()) {
      if (refState === "invalid") return setError("That referral code wasn't found. Check it, or clear the box to continue without one.");
      if (refState === "checking") return setError("Checking the referral code… try again in a second.");
    }
    const refCode = showRef && refState === "valid" ? normalizeReferralCode(ref) : null;
    if (refCode) setPendingReferral(refCode);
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
        const { data, error: err } = await sb.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: `${origin}/auth/callback/`, ...(refCode ? { data: { referral_code: refCode } } : {}) },
        });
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
      <div className="hl-rim relative z-10 w-full max-w-sm rounded-2xl [--hl-r:16px]">
        <div className="space-y-5 rounded-2xl bg-card p-6">
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <a href={LANDING_URL} className="flex items-center gap-2 text-sm font-medium text-zinc-400 hover:text-zinc-200">
                <BrandMark className="size-6" /> Hirelens AI
              </a>
              <a href={LANDING_URL} className="text-xs text-zinc-500 underline-offset-2 hover:text-zinc-300 hover:underline">
                ← Back to home
              </a>
            </div>
            <h1 className="text-2xl font-semibold tracking-tight">{COPY[mode].title}</h1>
          </div>

          {!sb && !devAuth && (
            <Alert variant="warning">
              <AlertDescription>Sign-in isn&apos;t configured on this deployment.</AlertDescription>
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
              {showRef && (
                <div className="space-y-1.5">
                  <Label htmlFor="ref">
                    Referral code <span className="font-normal text-zinc-500">(optional)</span>
                  </Label>
                  <Input
                    id="ref"
                    autoComplete="off"
                    autoCapitalize="characters"
                    spellCheck={false}
                    placeholder="HLR-XXXXXX"
                    value={ref}
                    onChange={(e) => {
                      setRef(e.target.value);
                      setError(null);
                    }}
                    aria-describedby="ref-help"
                    aria-invalid={refState === "invalid"}
                    className="font-mono uppercase placeholder:normal-case"
                  />
                  <p id="ref-help" className="text-xs" aria-live="polite">
                    {refState === "valid" ? (
                      <span className="text-emerald-300">Code found. Thanks for joining through a friend.</span>
                    ) : refState === "invalid" ? (
                      <span className="text-red-300">Code not found. Check it with whoever shared it.</span>
                    ) : refState === "checking" ? (
                      <span className="text-zinc-400">Checking…</span>
                    ) : (
                      <span className="text-zinc-400">Got one from a friend or your college? Add it here. It can&apos;t be added later.</span>
                    )}
                  </p>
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
              {googleOn && inApp ? (
                // Android app: Google doesn't allow its sign-in inside an app's web view, so it opens in the phone's
                // browser and comes back to the app (com.hirelens.app://auth/callback).
                <Button variant="outline" className="w-full justify-center gap-2" disabled={busy} onClick={() => void googleInApp()}>
                  Continue with Google
                </Button>
              ) : googleOn ? (
                <>
                  <div ref={gsiBox} className="flex min-h-10 w-full justify-center" aria-label="Continue with Google" />
                  {gsi !== "ready" && (
                    <Button variant="outline" className="w-full justify-center gap-2" disabled={busy || gsi === "loading"} onClick={() => void google()}>
                      Continue with Google
                    </Button>
                  )}
                </>
              ) : (
                /* Shown as "coming soon" until the Google provider is switched on in Supabase (NEXT_PUBLIC_GOOGLE_SIGNIN=true). */
                <Button variant="outline" className="w-full justify-center gap-2" disabled aria-disabled="true" title="Coming soon">
                  Continue with Google
                  <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-medium text-zinc-300">Coming soon</span>
                </Button>
              )}
            </>
          )}

          <div className="flex items-center justify-between border-t border-white/10 pt-4 text-sm">
            {mode === "forgot" ? (
              <button className="text-zinc-300 underline-offset-2 hover:underline" onClick={() => switchMode("signin")}>
                Back to sign in
              </button>
            ) : (
              <span className="text-xs text-zinc-500">Your resume and job data stay private to your account.</span>
            )}

          </div>
        </div>
        <p className="mt-4 text-center text-xs text-zinc-500">
          By continuing you agree to the{" "}
          <a href="/terms/" className="underline underline-offset-2 hover:text-zinc-300">Terms</a> and{" "}
          <a href="/privacy/" className="underline underline-offset-2 hover:text-zinc-300">Privacy policy</a>.{" "}
          <a href="/docs/" className="underline underline-offset-2 hover:text-zinc-300">How Hirelens AI works</a>
        </p>
        <p className="mt-2 text-center text-[11px] text-zinc-600">
          Early access from a small pre-seed team. <a href="/docs/#a-note-from-the-founders" className="underline underline-offset-2 hover:text-zinc-400">A note from the founders</a>
        </p>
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

/** Hirelens AI's Google OAuth client (public; the secret lives only in Supabase). */
const GOOGLE_CLIENT_ID = "674855685013-m5ieeqas0gohfa42sim9nm13ceeru5ge.apps.googleusercontent.com";
type Gsi = { initialize: (o: Record<string, unknown>) => void; renderButton: (el: HTMLElement, o: Record<string, unknown>) => void };
function loadGsi(): Promise<Gsi> {
  const w = window as unknown as { google?: { accounts?: { id?: Gsi } } };
  if (w.google?.accounts?.id) return Promise.resolve(w.google.accounts.id);
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client";
    s.async = true;
    s.onload = () => (w.google?.accounts?.id ? resolve(w.google.accounts.id) : reject(new Error("gsi")));
    s.onerror = () => reject(new Error("gsi"));
    document.head.appendChild(s);
  });
}
