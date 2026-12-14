"use client";

import { AlertTriangle, X } from "lucide-react";
import { useState } from "react";
import type { AdminAlertDto } from "@hirelens/shared";

/** Operational warnings for admins only (the API sends none to other users). Dismissed per session. */
export function AdminAlerts({ alerts }: { alerts: AdminAlertDto[] }) {
  const [hidden, setHidden] = useState<string[]>([]);
  const show = alerts.filter((a) => !hidden.includes(a.id));
  if (!show.length) return null;
  return (
    <div role="region" aria-label="Admin alerts" className="space-y-1 px-3 pt-2">
      {show.map((a) => (
        <div
          key={a.id}
          role="alert"
          className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${a.level === "error" ? "border-red-400/40 bg-red-500/10 text-red-100" : "border-amber-400/40 bg-amber-500/10 text-amber-100"}`}
        >
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          <p className="flex-1">
            <span className="font-medium">Admin · {a.title}.</span> {a.detail}
          </p>
          <button type="button" aria-label="Dismiss" onClick={() => setHidden((h) => [...h, a.id])} className="rounded p-0.5 hover:bg-white/10">
            <X className="size-3.5" aria-hidden="true" />
          </button>
        </div>
      ))}
    </div>
  );
}
