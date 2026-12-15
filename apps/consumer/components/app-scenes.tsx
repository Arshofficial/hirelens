"use client";

import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { APP_URL } from "@/lib/links";

const APK_URL = process.env.NEXT_PUBLIC_ANDROID_APK_URL ?? "https://github.com/Arshofficial/hirelens/releases/download/android-latest/HireLens.apk";
const SCENES = [
  { src: "/scenes/commute.svg", caption: "On the way home: every job scored against your resume." },
  { src: "/scenes/cafe.svg", caption: "Apply now opens the employer's form in the app and fills it in." },
  { src: "/scenes/evening.svg", caption: "You check every answer, then you press Submit." },
];

/** Three illustrated scenes of the Android app, labelled as illustrations, and the APK with GitHub's live download count. */
export function AppScenes() {
  const [count, setCount] = useState<number | null>(null);
  const [url, setUrl] = useState(APK_URL);
  useEffect(() => {
    fetch("https://api.github.com/repos/Arshofficial/hirelens/releases?per_page=100")
      .then((r) => (r.ok ? r.json() : null))
      .then((rs: { tag_name: string; created_at: string; assets?: { name: string; download_count: number; browser_download_url: string }[] }[] | null) => {
        if (!rs) return;
        const apk = (r: (typeof rs)[number]) => (r.assets ?? []).find((a) => a.name.toLowerCase().endsWith(".apk"));
        const n = rs.reduce((s, r) => s + (apk(r)?.download_count ?? 0), 0);
        if (n > 0) setCount(n);
        // Link the newest numbered build: its count is kept (the "android-latest" file is replaced each build).
        const newest = rs.filter((r) => /^android-v\d+$/.test(r.tag_name) && apk(r)).sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
        if (newest) setUrl(apk(newest)!.browser_download_url);
      })
      .catch(() => undefined);
  }, []);
  return (
    <div className="mx-auto max-w-5xl">
      <ul className="grid gap-4 sm:grid-cols-3">
        {SCENES.map((s) => (
          <li key={s.src} className="hl-rim hl-rim-hover overflow-hidden rounded-2xl border border-border bg-card text-left [--hl-r:16px]">
            <div className="relative">
              {/* eslint-disable-next-line @next/next/no-img-element -- static SVG illustration */}
              <img src={s.src} alt="" className="block aspect-[3/2] w-full" loading="lazy" />
              <span className="absolute top-2 left-2 rounded-full bg-black/55 px-2 py-0.5 text-[10px] tracking-wide text-zinc-200 backdrop-blur">Illustration</span>
            </div>
            <p className="px-4 py-3 text-sm text-muted-foreground">{s.caption}</p>
          </li>
        ))}
      </ul>
      <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
        <a href={url} className="inline-flex items-center gap-2 rounded-full bg-foreground px-5 py-2.5 text-sm font-medium text-background">
          <Download className="size-4" aria-hidden="true" /> Get the Android app
          {count !== null && <span className="text-xs font-normal opacity-60">· {count.toLocaleString("en-IN")} download{count === 1 ? "" : "s"}</span>}
        </a>
        <a href={`${APP_URL}/android/`} className="text-sm text-muted-foreground underline underline-offset-4">
          How to install
        </a>
      </div>
    </div>
  );
}
