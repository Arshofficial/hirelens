"use client";

import Link from "next/link";
import { DOC_PAGES, DocsView, type DocId } from "@/components/views/docs-view";
import { cn } from "@/lib/utils";

/** Public, sign-in-free page for one doc (linkable, shareable, readable by AI tools). */
export function PublicDoc({ id }: { id: DocId }) {
  return (
    <main id="main" className="mx-auto max-w-3xl px-4 py-10">
      <nav aria-label="Docs" className="mb-8 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <Link href="/" className="font-semibold">
          Hirelens AI
        </Link>
        <span className="text-zinc-600">/</span>
        {DOC_PAGES.map((p) => (
          <Link key={p.id} href={p.path} aria-current={p.id === id ? "page" : undefined} className={cn(p.id === id ? "text-white underline underline-offset-4" : "text-zinc-400 hover:text-white")}>
            {p.label}
          </Link>
        ))}
      </nav>
      <DocsView initial={id} tabs={false} />
    </main>
  );
}
