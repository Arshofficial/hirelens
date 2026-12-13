"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { warmUp } from "@/lib/api";
import { useNetwork } from "@/lib/network";

/** Free Render services sleep after inactivity; show a friendly banner while the API wakes. */
export function ApiStatus() {
  const [state, setState] = useState<"checking" | "waking" | "up" | "down">("checking");
  const { online } = useNetwork();
  useEffect(() => {
    let alive = true;
    warmUp(() => alive && setState("waking")).then((ok) => alive && setState(ok ? "up" : "down"));
    return () => {
      alive = false;
    };
  }, []);
  // Offline is shown by the network banner; don't blame the server for it.
  if (!online) return null;
  if (state === "waking")
    return (
      <div role="status" aria-live="polite" className="flex items-center justify-center gap-2 bg-secondary px-4 py-2 text-sm">
        <Loader2 className="size-4 animate-spin" aria-hidden="true" />
        Waking up the API (free hosting sleeps when idle) — usually under a minute…
      </div>
    );
  if (state === "down")
    return (
      <div role="alert" className="bg-destructive px-4 py-2 text-center text-sm text-destructive-foreground">
        The API isn&apos;t responding. Please refresh in a minute.
      </div>
    );
  return null;
}
