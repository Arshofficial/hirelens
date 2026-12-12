"use client";

import { useId, useState } from "react";
import type { CitedChunk } from "@hirelens/shared";

/** Inline, keyboard-accessible citation chip: a toggle button that reveals the cited chunk. */
export function Citation({ label, chunk, quote }: { label: string; chunk?: CitedChunk; quote?: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  if (!chunk) return <span className="text-xs text-muted-foreground">[{label}]</span>;
  return (
    <span className="inline">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        aria-label={`Source ${label}: ${chunk.documentTitle}, chunk ${chunk.ord + 1}`}
        onClick={() => setOpen((o) => !o)}
        className="rounded bg-secondary px-1.5 py-0.5 align-baseline text-xs font-medium text-secondary-foreground hover:bg-accent"
      >
        {label}
      </button>
      {open && (
        <span id={id} role="note" className="mt-1 block max-w-prose rounded-md border bg-card p-3 text-xs shadow-sm">
          <span className="mb-1 block font-medium">
            {chunk.documentTitle} · chunk {chunk.ord + 1}
          </span>
          <span className="block whitespace-pre-wrap text-muted-foreground">{highlight(chunk.content, quote)}</span>
        </span>
      )}
    </span>
  );
}

function highlight(text: string, quote?: string) {
  if (!quote) return text;
  const i = text.toLowerCase().indexOf(quote.toLowerCase().slice(0, 60));
  if (i < 0) return text;
  const end = i + Math.min(quote.length, text.length - i);
  return (
    <>
      {text.slice(0, i)}
      <mark className="bg-violet-500/40 text-foreground">{text.slice(i, end)}</mark>
      {text.slice(end)}
    </>
  );
}
