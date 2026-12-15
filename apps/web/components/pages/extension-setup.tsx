"use client";

import Link from "next/link";
import { useState } from "react";
import { Check, Download, Loader2, PlugZap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ApiError, api } from "@/lib/api";
import { sendTokenToExtension, useExtensionPresent } from "@/lib/extension";
import { useSession } from "@/lib/session";

/** Install and connect the Hirelens AI browser extension (Chrome and Edge on a computer). */
export function ExtensionSetup() {
  const { ready, auth } = useSession();
  const present = useExtensionPresent();
  const [state, setState] = useState<"idle" | "busy" | "done" | "no-ext">("idle");
  const [error, setError] = useState<string | null>(null);

  async function connect() {
    setState("busy");
    setError(null);
    try {
      const { token } = await api<{ token: string }>(auth, "/v1/extension/token", { body: {} });
      setState((await sendTokenToExtension(token)) ? "done" : "no-ext");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't connect right now.");
      setState("idle");
    }
  }

  return (
    <main id="main" className="mx-auto max-w-2xl space-y-6 px-4 py-10">
      <Link href="/" className="text-sm font-semibold">
        Hirelens AI
      </Link>
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold">Hirelens AI browser extension</h1>
        <p className="text-sm text-zinc-400">
          For Chrome and Edge on a computer. On an employer&apos;s application form, click the Hirelens AI button: it fills your details, cover note and answers
          and attaches your resume. You check everything, complete any step the site asks for, and submit. It never submits for you.
        </p>
      </header>

      <section className="space-y-3 rounded-xl border p-4">
        <h2 className="font-medium">1. Install (test version)</h2>
        <ol className="list-decimal space-y-1.5 pl-5 text-sm text-zinc-300">
          <li>
            <a className="underline underline-offset-2" href="/hirelens-extension.zip" download>
              <Download className="mr-1 inline size-3.5" aria-hidden="true" />
              Download the extension
            </a>{" "}
            and unzip it.
          </li>
          <li>
            Open <code className="rounded bg-white/10 px-1">chrome://extensions</code> (Edge: <code className="rounded bg-white/10 px-1">edge://extensions</code>) and turn on
            Developer mode.
          </li>
          <li>Click “Load unpacked” and choose the unzipped folder. Pin Hirelens AI to the toolbar.</li>
        </ol>
        <p className="text-xs text-zinc-500">It will be on the Chrome Web Store and Edge Add-ons soon, with one-click install.</p>
      </section>

      <section className="space-y-3 rounded-xl border p-4">
        <h2 className="font-medium">2. Connect it to your account</h2>
        {!ready ? (
          <Loader2 className="size-4 animate-spin" aria-label="Loading" />
        ) : !auth.token ? (
          <p className="text-sm text-zinc-300">
            <Link className="underline underline-offset-2" href="/login/">
              Sign in
            </Link>{" "}
            first, then come back to this page.
          </p>
        ) : (
          <>
            <p className="text-sm text-zinc-300">{present ? "The extension is installed in this browser." : "Install the extension first, then reload this page."}</p>
            <Button onClick={() => void connect()} disabled={!present || state === "busy"} aria-busy={state === "busy"}>
              {state === "busy" ? <Loader2 className="animate-spin" aria-hidden="true" /> : state === "done" ? <Check aria-hidden="true" /> : <PlugZap aria-hidden="true" />}
              {state === "done" ? "Connected" : "Connect this browser"}
            </Button>
            {state === "done" && <p className="text-sm text-emerald-300">Done. Open a job you prepared with Apply with AI and click the Hirelens AI button.</p>}
            {state === "no-ext" && <p className="text-sm text-amber-300">The extension didn&apos;t answer. Reload this page and try again.</p>}
            {error && <p className="text-sm text-red-300">{error}</p>}
          </>
        )}
      </section>
    </main>
  );
}
