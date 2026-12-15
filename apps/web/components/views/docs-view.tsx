"use client";

import { useEffect, useState } from "react";
import { BookOpen, Bot, ExternalLink } from "lucide-react";
import { Markdown } from "@/components/markdown";
import { LoadingState } from "@/components/states";
import { cn } from "@/lib/utils";

export const DOC_PAGES = [
  { id: "how-it-works", label: "How it works", path: "/docs/" },
  { id: "privacy", label: "Privacy", path: "/privacy/" },
  { id: "terms", label: "Terms", path: "/terms/" },
  { id: "pricing", label: "Pricing & refunds", path: "/pricing/" },
] as const;
export type DocId = (typeof DOC_PAGES)[number]["id"];

/** Docs, privacy policy and terms: same Markdown files the public pages and /llms.txt use. */
export function DocsView({ initial = "how-it-works", tabs = true }: { initial?: DocId; tabs?: boolean }) {
  const [page, setPage] = useState<DocId>(initial);
  const [text, setText] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (text[page]) return;
    setFailed(false);
    fetch(`/docs/${page}.md`)
      .then((r) => (r.ok ? r.text() : Promise.reject()))
      .then((t) => setText((all) => ({ ...all, [page]: t })))
      .catch(() => setFailed(true));
  }, [page, text]);

  // Links like /docs/#section jump to that heading once the page has loaded.
  useEffect(() => {
    if (!text[page] || typeof window === "undefined" || !window.location.hash) return;
    requestAnimationFrame(() => document.getElementById(decodeURIComponent(window.location.hash.slice(1)))?.scrollIntoView());
  }, [text, page]);

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      {tabs && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div role="tablist" aria-label="Docs and legal" className="flex gap-1 rounded-lg border border-white/10 bg-white/5 p-1">
            {DOC_PAGES.map((p) => (
              <button
                key={p.id}
                role="tab"
                aria-selected={page === p.id}
                onClick={() => setPage(p.id)}
                className={cn("rounded-md px-3 py-1.5 text-sm", page === p.id ? "bg-white text-black" : "text-zinc-300 hover:text-white")}
              >
                {p.label}
              </button>
            ))}
          </div>
          <a href={DOC_PAGES.find((p) => p.id === page)!.path} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-white">
            Open as page <ExternalLink className="size-3" aria-hidden="true" />
          </a>
        </div>
      )}
      {failed ? (
        <p role="alert" className="text-sm text-zinc-400">
          Couldn&apos;t load this page. Check your connection and try again.
        </p>
      ) : text[page] ? (
        <article aria-label={DOC_PAGES.find((p) => p.id === page)!.label}>
          <Markdown source={text[page]!} />
        </article>
      ) : (
        <LoadingState label="Loading…" rows={4} />
      )}
      <aside className="flex items-start gap-3 rounded-xl border border-white/10 bg-white/5 p-4 text-sm text-zinc-300">
        <Bot className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <p>
          Asking an AI about Hirelens AI? Give it <a className="underline" href="/llms-full.txt" target="_blank" rel="noreferrer">/llms-full.txt</a>: every page here in one file.
          Index for AI tools: <a className="underline" href="/llms.txt" target="_blank" rel="noreferrer">/llms.txt</a>.
        </p>
      </aside>
    </div>
  );
}

export { BookOpen as DocsIcon };
