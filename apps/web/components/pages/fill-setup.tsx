"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Check, ClipboardCopy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { bookmarkletUrl } from "@/lib/bookmarklet";
import { copyText } from "@/lib/utils";

/** How to add the "Fill with Hirelens AI" bookmark, on iPhone (Safari) and on a computer. */
export function FillSetup() {
  const [url, setUrl] = useState("");
  const [copied, setCopied] = useState(false);
  useEffect(() => setUrl(bookmarkletUrl()), []);
  return (
    <main id="main" className="mx-auto max-w-2xl space-y-6 px-4 py-10">
      <Link href="/" className="text-sm font-semibold">
        Hirelens AI
      </Link>
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold">Fill with Hirelens AI</h1>
        <p className="text-sm text-zinc-400">
          A bookmark that fills an employer&apos;s application form with the details you copied in Hirelens AI: name, email, phone, links, cover note and answers. You
          attach the resume, check everything and submit. It never submits for you.
        </p>
      </header>

      <section className="space-y-3 rounded-xl border p-4">
        <h2 className="font-medium">On iPhone or iPad (Safari)</h2>
        <ol className="list-decimal space-y-2 pl-5 text-sm text-zinc-300">
          <li>
            Copy the bookmark code:{" "}
            <Button size="sm" variant="outline" onClick={() => void copyText(url).then(() => setCopied(true))} disabled={!url}>
              {copied ? <Check aria-hidden="true" /> : <ClipboardCopy aria-hidden="true" />} {copied ? "Copied" : "Copy bookmark code"}
            </Button>
          </li>
          <li>In Safari, tap Share › Add Bookmark on this page. Name it “Fill with Hirelens AI” and save.</li>
          <li>Open Bookmarks, tap Edit, open “Fill with Hirelens AI”, clear its address and paste the code. Tap Done.</li>
        </ol>
      </section>

      <section className="space-y-3 rounded-xl border p-4">
        <h2 className="font-medium">On a computer</h2>
        <p className="text-sm text-zinc-300">Drag this button to your bookmarks bar:</p>
        {url && (
          <a href={url} onClick={(e) => e.preventDefault()} className="inline-block rounded-md bg-white px-3 py-1.5 text-sm font-medium text-zinc-900">
            Fill with Hirelens AI
          </a>
        )}
      </section>

      <section className="space-y-2 rounded-xl border p-4">
        <h2 className="font-medium">Using it</h2>
        <ol className="list-decimal space-y-1 pl-5 text-sm text-zinc-300">
          <li>In Hirelens AI, open the job and tap Apply with AI › Copy my details.</li>
          <li>Open the job on the employer&apos;s site and go to the application form.</li>
          <li>Tap the “Fill with Hirelens AI” bookmark. If Safari asks, tap Paste.</li>
          <li>Attach your resume PDF, check every field, complete any check the site asks for, and submit.</li>
        </ol>
      </section>
    </main>
  );
}
