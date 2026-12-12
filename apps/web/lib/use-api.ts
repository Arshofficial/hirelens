"use client";

import { useCallback, useEffect, useState } from "react";
import { ApiError, api } from "./api";
import { useSession } from "./session";

/** Fetch on mount with explicit loading / error / data states and a reload(). */
export function useApi<T>(path: string | null) {
  const { auth, ready } = useSession();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(true);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    if (!ready || !path) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    api<T>(auth, path)
      .then((d) => !cancelled && setData(d))
      .catch((e: unknown) => !cancelled && setError(e instanceof ApiError ? e : new ApiError("INTERNAL", String(e), 0)))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [auth, ready, path, nonce]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);
  return { data, error, loading, reload, setData };
}
