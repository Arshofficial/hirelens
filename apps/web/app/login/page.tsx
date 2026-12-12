"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { useSession } from "@/lib/session";
import { supabase } from "@/lib/supabase";

export default function Login() {
  const router = useRouter();
  const { auth, setDemo, devSignIn } = useSession();
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [message, setMessage] = useState("");
  const sb = supabase();
  const devAuth = process.env.NEXT_PUBLIC_DEV_AUTH === "true";
  const redirectTo = typeof window === "undefined" ? undefined : `${window.location.origin}/auth/callback/`;

  useEffect(() => {
    if (auth.token) router.replace("/dashboard/");
  }, [auth.token, router]);

  async function magicLink(e: React.FormEvent) {
    e.preventDefault();
    if (devAuth) {
      devSignIn(email);
      return;
    }
    if (!sb) return;
    setState("sending");
    const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: redirectTo } });
    if (error) {
      setState("error");
      setMessage(error.message);
    } else setState("sent");
  }

  return (
    <main id="main" className="mx-auto flex min-h-screen max-w-md items-center px-4">
      <Card className="w-full">
        <CardHeader>
          <CardTitle>
            <h1>Sign in to HireLens</h1>
          </CardTitle>
          <CardDescription>Your documents are private to your account (Postgres row-level security).</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {!sb && !devAuth && (
            <Alert variant="warning">
              <AlertDescription>Sign-in isn&apos;t configured on this deployment. You can still explore the demo.</AlertDescription>
            </Alert>
          )}
          {sb && (
            <Button className="w-full" variant="outline" onClick={() => sb.auth.signInWithOAuth({ provider: "google", options: { redirectTo } })}>
              Continue with Google
            </Button>
          )}
          {(sb || devAuth) && (
            <form onSubmit={magicLink} className="space-y-3" aria-describedby="magic-help">
              <div className="space-y-1.5">
                <Label htmlFor="email">Email</Label>
                <Input id="email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
              </div>
              <p id="magic-help" className="text-xs text-muted-foreground">
                {devAuth ? "Local dev sign-in (AUTH_MODE=dev)." : "We'll email you a one-time sign-in link."}
              </p>
              <Button type="submit" className="w-full" disabled={state === "sending"}>
                {state === "sending" ? "Sending…" : devAuth ? "Sign in (dev)" : "Email me a magic link"}
              </Button>
              <div aria-live="polite" className="text-sm">
                {state === "sent" && <p className="text-success">Check your inbox for the sign-in link.</p>}
                {state === "error" && <p className="text-destructive">{message}</p>}
              </div>
            </form>
          )}
          <div className="flex items-center justify-between border-t pt-4 text-sm">
            <Link href="/" className="underline underline-offset-2">
              Back
            </Link>
            <button
              className="underline underline-offset-2"
              onClick={() => {
                setDemo(true);
                router.push("/dashboard/");
              }}
            >
              Try the demo instead
            </button>
          </div>
        </CardContent>
      </Card>
    </main>
  );
}
