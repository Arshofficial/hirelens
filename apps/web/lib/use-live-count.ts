"use client";

import { useEffect, useState } from "react";
import { apiStream } from "./api";
import { useSession } from "./session";

/** Subscribes to the server's live pool-size stream; reconnects with backoff if it drops. */
export function useLivePoolCount(): number | null {
  const { auth } = useSession();
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => {
    if (!auth.token) return;
    const ctrl = new AbortController();
    let retry = 1000;
    let stopped = false;
    const connect = async () => {
      while (!stopped) {
        try {
          await apiStream(auth, "/v1/postings/live", null, (event, data) => {
            if (event === "count") {
              setCount((data as { total: number }).total);
              retry = 1000;
            }
          }, ctrl.signal);
        } catch {
          /* dropped: fall through to reconnect */
        }
        if (stopped) break;
        await new Promise((r) => setTimeout(r, retry));
        retry = Math.min(retry * 2, 30_000);
      }
    };
    void connect();
    return () => {
      stopped = true;
      ctrl.abort();
    };
  }, [auth]);
  return count;
}
