import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Hirelens AI for Android", description: "Apply from your phone: the Hirelens AI Android app fills employer forms and attaches your Hirelens AI resume.", alternates: { canonical: "/android/" }, openGraph: { title: "Hirelens AI for Android", description: "Apply from your phone: the Hirelens AI Android app fills employer forms and attaches your Hirelens AI resume.", url: "/android/", images: ["/og.png"] } };

// The APK is published as a GitHub release asset; this page links to the latest one.
const APK_URL = process.env.NEXT_PUBLIC_ANDROID_APK_URL ?? "https://github.com/Arshofficial/hirelens/releases/download/android-latest/HireLens.apk";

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
      {APK_URL ? (
        <a href={APK_URL} className="inline-block rounded-md bg-white px-4 py-2 text-sm font-medium text-zinc-900">
          Download the app (APK)
        </a>
      ) : (
        <p className="rounded-xl border p-4 text-sm text-zinc-300">The Android app is in testing and will be available here soon.</p>
      )}
      <section className="space-y-2 rounded-xl border p-4">
        <h2 className="font-medium">Installing</h2>
        <ol className="list-decimal space-y-1 pl-5 text-sm text-zinc-300">
          <li>Download the APK on your Android phone.</li>
          <li>Open it. If Android asks, allow installs from your browser for this one app.</li>
          <li>Open Hirelens AI and sign in with the same account.</li>
        </ol>
        <p className="text-xs text-zinc-500">The app isn&apos;t on Google Play yet, so Android shows a warning for apps from outside the Play Store.</p>
      </section>
    </main>
  );
}
