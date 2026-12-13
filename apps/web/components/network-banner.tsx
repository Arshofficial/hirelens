"use client";

import { useEffect, useState } from "react";
import { CloudOff, Loader2, Wifi } from "lucide-react";
import { sendQueued, type Auth } from "@/lib/api";
import { useNetwork } from "@/lib/network";
import { flushOutbox, pending, subscribeOutbox } from "@/lib/outbox";

/**
 * Shows when the connection drops (work stays saved on this device) and, once it's back, sends the changes
 * that waited offline. Mount once, with the signed-in user's auth.
 */
export function NetworkBanner({ auth }: { auth: Auth }) {
  const { online } = useNetwork();
  const [waiting, setWaiting] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [back, setBack] = useState(false);

  useEffect(() => {
    const update = () => setWaiting(pending().length);
    update();
    const off = subscribeOutbox(update);
    return () => void off();
  }, []);

  // Back online (or app opened with changes still waiting): send them.
  useEffect(() => {
    if (!online || !auth.token || pending().length === 0) return;
    setSyncing(true);
    void flushOutbox((item) => sendQueued(auth, item)).finally(() => setSyncing(false));
  }, [online, auth, waiting]);

  // A short "back online" note after an outage.
  const [wasOffline, setWasOffline] = useState(false);
  useEffect(() => {
    if (!online) setWasOffline(true);
    else if (wasOffline) {
      setBack(true);
      const t = setTimeout(() => (setBack(false), setWasOffline(false)), 4000);
      return () => clearTimeout(t);
    }
  }, [online, wasOffline]);

  if (!online)
    return (
      <div role="status" aria-live="polite" className="flex items-center justify-center gap-2 bg-amber-500/15 px-4 py-2 text-center text-sm text-amber-100">
        <CloudOff className="size-4 shrink-0" aria-hidden="true" />
        You&apos;re offline. Your chats and work are saved on this device{waiting ? ` (${waiting} change${waiting === 1 ? "" : "s"} waiting)` : ""} and will sync when you&apos;re back.
      </div>
    );
  if (syncing || (back && waiting))
    return (
      <div role="status" aria-live="polite" className="flex items-center justify-center gap-2 bg-secondary px-4 py-2 text-sm">
        <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Back online — syncing {waiting} change{waiting === 1 ? "" : "s"}…
      </div>
    );
  if (back)
    return (
      <div role="status" aria-live="polite" className="flex items-center justify-center gap-2 bg-emerald-500/15 px-4 py-2 text-sm text-emerald-100">
        <Wifi className="size-4" aria-hidden="true" /> Back online. Everything is synced.
      </div>
    );
  return null;
}
