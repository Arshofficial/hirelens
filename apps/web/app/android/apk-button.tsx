"use client";
import { APK_URL, downloadsLabel, useApkDownloads } from "@/lib/apk";

/** Download button with the live download count from GitHub (shown once known). */
export function ApkButton() {
  const downloads = downloadsLabel(useApkDownloads());
  return (
    <a href={APK_URL} className="inline-flex items-center gap-2 rounded-md bg-white px-4 py-2 text-sm font-medium text-zinc-900">
      Download the app (APK)
      {downloads && <span className="text-xs font-normal text-zinc-500">· {downloads}</span>}
    </a>
  );
}
