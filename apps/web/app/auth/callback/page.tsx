"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ErrorState, LoadingState } from "@/components/states";
import { supabase } from "@/lib/supabase";

/** OAuth / magic-link landing. With detectSessionInUrl, supabase-js exchanges the PKCE code during init. */
export default function AuthCallback() {
  const router = useRouter();
  const [error, setError] = useState<Error | null>(null);
  useEffect(() => {
    const sb = supabase();
    if (!sb) return setError(new Error("Sign-in isn't configured"));
    const urlError = new URLSearchParams(window.location.search).get("error_description");
    if (urlError) return setError(new Error(urlError));
    sb.auth.getSession().then(({ data, error: e }) =>
      data.session ? router.replace("/dashboard/") : setError(new Error(e?.message ?? "Sign-in link expired or already used")),
    );
  }, [router]);
  return (
    <main id="main" className="mx-auto max-w-md px-4 py-24">
      {error ? <ErrorState error={error} onRetry={() => router.replace("/login/")} /> : <LoadingState label="Signing you in…" rows={1} />}
    </main>
  );
}
