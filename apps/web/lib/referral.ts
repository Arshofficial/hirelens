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

const SOURCE_KEY = "hirelens.signupSource";

/** Remember where the visitor came from (e.g. ?src=vic on Vic's WhatsApp link) until they're signed in. */
export function rememberSignupSource(src: string | null) {
  if (!src || !/^[a-z0-9-]{2,24}$/i.test(src)) return;
  try {
    window.localStorage.setItem(SOURCE_KEY, src.toLowerCase());
  } catch {
    /* storage blocked */
  }
}

/** After sign-in, record the sign-up source on the account once (the server keeps only the first, new accounts only). */
export function useClaimSignupSource(auth: Auth, ready: boolean) {
  const tried = useRef<string | null>(null);
  useEffect(() => {
    if (!ready || !auth.token || tried.current === auth.token) return;
    tried.current = auth.token;
    let src: string | null = null;
    try {
      src = window.localStorage.getItem(SOURCE_KEY);
    } catch {
      return;
    }
    if (!src) return;
    api(auth, "/v1/me/source", { body: { source: src } })
      .then(() => window.localStorage.removeItem(SOURCE_KEY))
      .catch((e) => {
        if (e instanceof ApiError && e.code !== "NETWORK" && e.status < 500) window.localStorage.removeItem(SOURCE_KEY);
      });
  }, [auth, ready]);
}
