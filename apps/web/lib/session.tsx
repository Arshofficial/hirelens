"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { setTokenRefresher, type Auth } from "./api";
import { supabase } from "./supabase";


type SessionState = {
  ready: boolean;
  auth: Auth;
  email: string | null;
  signOut: () => Promise<void>;
  devSignIn: (email: string) => void;
};

const Ctx = createContext<SessionState | null>(null);
const DEV_KEY = "hirelens.devToken";
/** Set once someone has signed in on this device: they see Sign in, not "Create your account". */
export const RETURNING_KEY = "hirelens.returning";

export function safeGet(store: Storage | undefined, k: string) {
  try {
    return store?.getItem(k) ?? null;
  } catch {
    return null;
  }
}
export function safeSet(store: Storage | undefined, k: string, v: string | null) {
  try {
    if (v === null) store?.removeItem(k);
    else store?.setItem(k, v);
  } catch {
    /* storage unavailable */
  }
}

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [email, setEmail] = useState<string | null>(null);

  useEffect(() => {

    // Local-only dev auth (API must run with AUTH_MODE=dev)
    const dev = process.env.NEXT_PUBLIC_DEV_AUTH === "true" ? safeGet(window.localStorage, DEV_KEY) : null;
    if (dev) {
      setToken(dev);
      setEmail(dev.split(":")[2] ?? null);
      setReady(true);
      return;
    }

    const sb = supabase();
    if (!sb) {
      setReady(true);
      return;
    }
    sb.auth.getSession().then(({ data }) => {
      setToken(data.session?.access_token ?? null);
      setEmail(data.session?.user.email ?? null);
      setReady(true);
    });
    const { data: sub } = sb.auth.onAuthStateChange((_e, session) => {
      setToken(session?.access_token ?? null);
      setEmail(session?.user.email ?? null);
    });
    setTokenRefresher(async () => {
      const { data } = await sb.auth.refreshSession();
      return data.session?.access_token ?? null;
    });
    // Coming back to the tab after a long while: refresh the token before the user's first click.
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      void sb.auth.getSession().then(({ data }) => {
        const exp = data.session?.expires_at ?? 0;
        if (data.session && exp * 1000 - Date.now() < 120_000) void sb.auth.refreshSession();
      });
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      sub.subscription.unsubscribe();
      setTokenRefresher(null);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  const signOut = useCallback(async () => {
    safeSet(window.localStorage, DEV_KEY, null);
    safeSet(window.localStorage, RETURNING_KEY, "1"); // next time: Sign in, not "Create your account"
    safeSet(window.localStorage, "hirelens.homeCountry", null); // a country picked by this account doesn't follow the next one
    await supabase()?.auth.signOut();
    setToken(null);
    setEmail(null);
  }, []);

  useEffect(() => {
    if (token) safeSet(window.localStorage, RETURNING_KEY, "1");
  }, [token]);

  const devSignIn = useCallback((mail: string) => {
    // Same email → same user id (like a real account), so history and documents follow the email.
    const id = uuidFromEmail(mail);
    const t = `dev:${id}:${mail}`;
    safeSet(window.localStorage, DEV_KEY, t);
    setToken(t);
    setEmail(mail);
  }, []);

  const value = useMemo<SessionState>(
    () => ({ ready, auth: { token }, email, signOut, devSignIn }),
    [ready, token, email, signOut, devSignIn],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useSession outside SessionProvider");
  return v;
}

/** Deterministic UUID-shaped id from an email (dev sign-in only; not a security boundary). */
function uuidFromEmail(email: string): string {
  const text = email.trim().toLowerCase();
  let h = [0x811c9dc5, 0x01000193, 0x9e3779b9, 0x85ebca6b];
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h = h.map((x, k) => Math.imul(x ^ (c + k * 31), 0x01000193 + k * 2) >>> 0);
  }
  const hex = h.map((x) => x.toString(16).padStart(8, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${((parseInt(hex[16]!, 16) & 0x3) | 0x8).toString(16)}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}
