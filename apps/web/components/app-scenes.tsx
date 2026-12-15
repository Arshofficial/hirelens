"use client";
import { Download } from "lucide-react";
import { APK_URL, downloadsLabel, useApkDownloads } from "@/lib/apk";

/** Three illustrated scenes of the Android app in use. Labelled as illustrations; captions describe the app, not anyone's experience. */
export const SCENES = [
  { src: "/scenes/commute.svg", caption: "On the way home: every job scored against your resume." },
  { src: "/scenes/cafe.svg", caption: "Apply now opens the employer's form in the app and fills it in." },
  { src: "/scenes/evening.svg", caption: "You check every answer, then you press Submit." },
];

export function AppScenes({ showDownload = true }: { showDownload?: boolean }) {
  const downloads = downloadsLabel(useApkDownloads());
  return (
    <section aria-labelledby="app-scenes-title" className="space-y-3">
      <h2 id="app-scenes-title" className="text-sm font-medium">
        Apply end to end in the Android app
      </h2>
      <ul className="grid gap-3 sm:grid-cols-3">
        {SCENES.map((s) => (
          <li key={s.src} className="hl-rim hl-rim-hover overflow-hidden rounded-2xl border border-white/10 bg-zinc-950 [--hl-r:16px]">
            <div className="relative">
              {/* eslint-disable-next-line @next/next/no-img-element -- static SVG illustration */}
              <img src={s.src} alt="" className="block aspect-[3/2] w-full" loading="lazy" />
              <span className="absolute top-2 left-2 rounded-full bg-black/55 px-2 py-0.5 text-[10px] tracking-wide text-zinc-300 backdrop-blur">Illustration</span>
            </div>
            <p className="px-3 py-2.5 text-xs leading-snug text-zinc-300">{s.caption}</p>
          </li>
        ))}
      </ul>
      {showDownload && (
        <a
          href={APK_URL}
          className="flex w-full items-center justify-center gap-2 rounded-full bg-white px-4 py-2.5 text-sm font-medium text-zinc-900"
        >
          <Download className="size-4" aria-hidden="true" /> Get the Android app
          {downloads && <span className="text-xs font-normal text-zinc-500">· {downloads}</span>}
        </a>
      )}
    </section>
  );
}
