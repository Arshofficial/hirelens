"use client";
import { useEffect, useState } from "react";

/** The Android app (APK) is a GitHub release asset. */
export const APK_URL = process.env.NEXT_PUBLIC_ANDROID_APK_URL ?? "https://github.com/Arshofficial/hirelens/releases/download/android-latest/HireLens.apk";
const RELEASES = "https://api.github.com/repos/Arshofficial/hirelens/releases?per_page=100";

type Release = { tag_name: string; created_at: string; assets?: { name: string; download_count: number; browser_download_url: string }[] };

/**
 * Live APK downloads, summed over every release's .apk assets (GitHub's own counter), and the newest numbered build's
 * link (its count is kept; the "android-latest" asset is replaced each build). Count is null until known, unreachable or zero.
 */
export function useApk(): { count: number | null; url: string } {
  const [state, setState] = useState<{ count: number | null; url: string }>({ count: null, url: APK_URL });
  useEffect(() => {
    let live = true;
    fetch(RELEASES, { headers: { Accept: "application/vnd.github+json" } })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((releases: Release[]) => {
        const apk = (r: Release) => (r.assets ?? []).find((a) => a.name.toLowerCase().endsWith(".apk"));
        const n = releases.reduce((s, r) => s + (apk(r)?.download_count ?? 0), 0);
        const newest = releases.filter((r) => /^android-v\d+$/.test(r.tag_name) && apk(r)).sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
        if (live) setState({ count: n > 0 ? n : null, url: newest ? apk(newest)!.browser_download_url : APK_URL });
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  return state;
}

export function downloadsLabel(n: number | null): string | null {
  if (!n) return null;
  return `${n.toLocaleString("en-IN")} download${n === 1 ? "" : "s"}`;
}
