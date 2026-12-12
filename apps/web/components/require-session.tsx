"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "@/lib/session";
import { LoadingState } from "./states";

export function RequireSession({ children }: { children: React.ReactNode }) {
  const { ready, auth } = useSession();
  const router = useRouter();
  const allowed = Boolean(auth.token) || auth.demo;
  useEffect(() => {
    if (ready && !allowed) router.replace("/login/");
  }, [ready, allowed, router]);
  if (!ready || !allowed) return <LoadingState label="Checking your session…" rows={1} />;
  return <>{children}</>;
}
