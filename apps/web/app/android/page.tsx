import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Hirelens AI for Android", description: "Apply from your phone: the Hirelens AI Android app fills employer forms and attaches your Hirelens AI resume.", alternates: { canonical: "/android/" }, openGraph: { title: "Hirelens AI for Android", description: "Apply from your phone: the Hirelens AI Android app fills employer forms and attaches your Hirelens AI resume.", url: "/android/", images: ["/og.png"] } };

import { ApkButton } from "./apk-button";
import { AppScenes } from "@/components/app-scenes";

export default function Page() {
  return (
    <main id="main" className="mx-auto max-w-2xl space-y-6 px-4 py-10">
      <Link href="/" className="text-sm font-semibold">
        Hirelens AI
      </Link>
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold">Hirelens AI for Android</h1>
        <p className="text-sm text-zinc-400">
          Apply without leaving Hirelens AI: the app opens the employer&apos;s form inside Hirelens AI, fills it in and attaches your resume. You check it, complete any
          step the site asks of you, and submit.
        </p>
      </header>
      <ApkButton />
      <section className="space-y-2 rounded-xl border p-4">
        <h2 className="font-medium">Installing</h2>
        <ol className="list-decimal space-y-1 pl-5 text-sm text-zinc-300">
          <li>Download the APK on your Android phone.</li>
          <li>Open it. If Android asks, allow installs from your browser for this one app.</li>
          <li>Open Hirelens AI and sign in with the same account.</li>
        </ol>
        <p className="text-xs text-zinc-500">The app isn&apos;t on Google Play yet, so Android shows a warning for apps from outside the Play Store.</p>
      </section>
      <AppScenes showDownload={false} />
    </main>
  );
}
