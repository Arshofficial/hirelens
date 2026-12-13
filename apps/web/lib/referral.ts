"use client";

import { useEffect, useRef } from "react";
import { normalizeReferralCode } from "@hirelens/shared";
import { API_URL, ApiError, api, type Auth } from "./api";
import { supabase } from "./supabase";

const KEY = "hirelens.pendingReferral";

/** Remember the code typed at sign-up until the account is signed in (email confirmation can come later). */
export function setPendingReferral(code: string | null) {
  try {
    if (code) window.localStorage.setItem(KEY, code);
    else window.localStorage.removeItem(KEY);
  } catch {
    /* storage blocked */
  }
}
function pendingReferral(): string | null {
  try {
    return window.localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

/** Is this a real code? Asked before the account exists, so it uses the public check. */
export async function checkReferral(raw: string): Promise<{ valid: boolean; code: string | null }> {
  const code = normalizeReferralCode(raw);
  if (!code) return { valid: false, code: null };
  const res = await fetch(`${API_URL}/public/referral/${encodeURIComponent(code)}`);
  if (!res.ok) throw new Error("check failed");
  const body = (await res.json()) as { valid: boolean };
  return { valid: body.valid, code };
}

/** After sign-in, attach the sign-up referral code to the account once. */
export function useClaimPendingReferral(auth: Auth, ready: boolean) {
  const tried = useRef<string | null>(null);
  useEffect(() => {
    if (!ready || !auth.token || tried.current === auth.token) return;
    tried.current = auth.token;
    void (async () => {
      let code = pendingReferral();
      if (!code) {
        const { data } = (await supabase()?.auth.getUser()) ?? { data: null };
        const meta = data?.user?.user_metadata as { referral_code?: string } | undefined;
        code = meta?.referral_code ?? null;
      }
      if (!code) return;
      try {
        await api(auth, "/v1/referrals/claim", { body: { code } });
        setPendingReferral(null);
      } catch (e) {
        // A wrong, own or already-set code won't work later either; a network error might.
        if (e instanceof ApiError && e.code !== "NETWORK" && e.status < 500) setPendingReferral(null);
      }
    })();
  }, [auth, ready]);
}
