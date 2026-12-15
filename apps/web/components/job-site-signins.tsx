"use client";

import { useEffect, useState } from "react";
import { keepJobSiteSignIns, nativeApplyBrowser, setKeepJobSiteSignIns } from "@/lib/native";

/**
 * Android app only: the person's consent to stay signed in to job sites inside the app, so the next application on the
 * same site opens straight at the form. Hirelens AI never sees or stores those passwords; the sign-ins stay on this
 * phone, and "Sign out of all job sites" removes them.
 */
export function JobSiteSignIns({ compact = false }: { compact?: boolean }) {
  const [inApp, setInApp] = useState(false);
  const [keep, setKeep] = useState(false);
  const [cleared, setCleared] = useState(false);
  useEffect(() => {
    setInApp(Boolean(nativeApplyBrowser()));
    setKeep(keepJobSiteSignIns());
  }, []);
  if (!inApp) return null;
  const browser = nativeApplyBrowser();
  return (
    <div className={compact ? "space-y-1" : "space-y-2 rounded-xl border bg-background/40 p-4"}>
      {!compact && <p className="font-medium">Job site sign-ins</p>}
      <label className="flex items-start gap-2 text-xs text-zinc-300">
        <input
          type="checkbox"
          className="mt-0.5"
          checked={keep}
          onChange={(e) => {
            setKeep(e.target.checked);
            setKeepJobSiteSignIns(e.target.checked);
            setCleared(false);
          }}
        />
        <span>
          Keep me signed in to job sites on this phone, so the next application opens at the form.{" "}
          <span className="text-zinc-500">Your passwords stay with the site and your phone&apos;s password manager; Hirelens AI never sees them.</span>
        </span>
      </label>
      {!compact && browser?.clearSignIns && (
        <button
          className="text-xs underline underline-offset-2"
          onClick={() => {
            void browser.clearSignIns?.().then(() => setCleared(true));
          }}
        >
          {cleared ? "Signed out of all job sites" : "Sign out of all job sites"}
        </button>
      )}
    </div>
  );
}
