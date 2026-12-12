"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { Auth } from "./api";
import { supabase } from "./supabase";
import { uuid } from "./utils";

type SessionState = {
  ready: boolean;
  auth: Auth;
  email: string | null;
  signOut: () => Promise<void>;
  devSignIn: (email: string) => void;
};

const Ctx = createContext<SessionState | null>(null);
const DEV_KEY = "hirelens.devToken";

function safeGet(store: Storage | undefined, k: string) {
  try {
    return store?.getItem(k) ?? null;
  } catch {
    return null;
  }
}
function safeSet(store: Storage | undefined, k: string, v: string | null) {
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
    return () => sub.subscription.unsubscribe();
  }, []);

  const signOut = useCallback(async () => {
    safeSet(window.localStorage, DEV_KEY, null);
    await supabase()?.auth.signOut();
    setToken(null);
    setEmail(null);
  }, []);

  const devSignIn = useCallback((mail: string) => {
    const id = uuid();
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
