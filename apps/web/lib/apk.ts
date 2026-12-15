"use client";
import { useEffect, useState } from "react";

/** The Android app (APK) is a GitHub release asset. */
export const APK_URL = process.env.NEXT_PUBLIC_ANDROID_APK_URL ?? "https://github.com/Arshofficial/hirelens/releases/download/android-latest/HireLens.apk";
const RELEASES = "https://api.github.com/repos/Arshofficial/hirelens/releases?per_page=100";

/** Live APK download count, summed over every release's .apk assets (GitHub's own counter). Null until known or if GitHub can't be reached. */
export function useApkDownloads(): number | null {
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    fetch(RELEASES, { headers: { Accept: "application/vnd.github+json" } })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((releases: { assets?: { name: string; download_count: number }[] }[]) => {
        const n = releases.flatMap((r) => r.assets ?? []).filter((a) => a.name.toLowerCase().endsWith(".apk")).reduce((s, a) => s + a.download_count, 0);
        if (live) setCount(n);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  return count;
}

export function downloadsLabel(n: number | null): string | null {
  if (n === null) return null;
  return `${n.toLocaleString("en-IN")} download${n === 1 ? "" : "s"}`;
}
