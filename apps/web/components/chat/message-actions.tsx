"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy, Pencil, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn, copyText } from "@/lib/utils";

/** "just now", "5 min ago", "2 h ago", "3 d ago", then a date. Re-renders every 30 s. */
export function useNow(everyMs = 30_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(t);
  }, [everyMs]);
  return now;
}
export function timeAgo(at: number, now: number): string {
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d < 7) return `${d} d ago`;
  return new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

function ActionButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      aria-label={label}
      title={label}
      className="rounded-md p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white"
    >
      {children}
    </button>
  );
}

function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <ActionButton
      label={done ? "Copied" : label}
      onClick={() =>
        void copyText(text).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        })
      }
    >
      {done ? <Check className="size-3.5" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />}
    </ActionButton>
  );
}

/**
 * A message the user sent. Hover (or tap, on phones) shows when it was sent and actions: copy, edit
 * (re-sends from here, replacing what came after), and retry when the reply failed.
 */
export function UserMessage({
  text,
  at,
  failed,
  disabled,
  onEdit,
  onRetry,
}: {
  text: string;
  at?: number;
  failed?: boolean;
  disabled?: boolean;
  onEdit: (text: string) => void;
  onRetry?: () => void;
}) {
  const now = useNow();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(text);
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (editing) box.current?.focus();
  }, [editing]);

  if (editing) {
    const save = () => {
      const t = draft.trim();
      if (!t) return;
      setEditing(false);
      if (t !== text) onEdit(t);
    };
    return (
      <div className="ml-auto w-full max-w-[85%] space-y-2 rounded-2xl bg-white/10 p-2.5">
        <label htmlFor="hl-edit-msg" className="sr-only">
          Edit message
        </label>
        <textarea
          id="hl-edit-msg"
          ref={box}
          value={draft}
          rows={Math.min(8, Math.max(2, draft.split("\n").length))}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              save();
            }
            if (e.key === "Escape") setEditing(false);
          }}
          className="w-full resize-none rounded-lg bg-zinc-950 px-3 py-2 text-base outline-none sm:text-sm"
        />
        <div className="flex justify-end gap-2">
          <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
            Cancel
          </Button>
          <Button size="sm" onClick={save} disabled={!draft.trim() || disabled} aria-label="Send edited message">
            Send
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="group flex flex-col items-end" data-open={open} onClick={() => setOpen((o) => !o)}>
      <div className="w-fit max-w-[85%] rounded-2xl bg-white/10 px-4 py-2.5 whitespace-pre-wrap">
        <span className="sr-only">You said: </span>
        {text}
      </div>
      <div
        className={cn(
          "mt-1 flex items-center gap-0.5 transition-opacity",
          failed ? "opacity-100" : "opacity-0 group-hover:opacity-100 group-data-[open=true]:opacity-100 focus-within:opacity-100",
        )}
      >
        {at && <span className="mr-1 text-xs text-zinc-500">{timeAgo(at, now)}</span>}
        {failed && onRetry && (
          <ActionButton label="Retry" onClick={onRetry}>
            <RotateCw className="size-3.5" aria-hidden="true" />
          </ActionButton>
        )}
        {!disabled && (
          <ActionButton
            label="Edit"
            onClick={() => {
              setDraft(text);
              setEditing(true);
            }}
          >
            <Pencil className="size-3.5" aria-hidden="true" />
          </ActionButton>
        )}
        <CopyButton text={text} />
      </div>
    </div>
  );
}

/** Under a Hirelens AI reply: copy (without citation markers), time, and retry when it failed. */
export function AssistantActions({ text, at, alwaysVisible, onRetry }: { text: string; at?: number; alwaysVisible?: boolean; onRetry?: () => void }) {
  const now = useNow();
  const plain = text.replace(/\s?\[S\d+\]/g, "").trim();
  return (
    <div
      className={cn(
        "flex items-center gap-0.5 transition-opacity",
        alwaysVisible ? "opacity-100" : "opacity-0 group-hover:opacity-100 group-data-[open=true]:opacity-100 focus-within:opacity-100",
      )}
    >
      {plain && <CopyButton text={plain} label="Copy reply" />}
      {onRetry && (
        <ActionButton label="Retry" onClick={onRetry}>
          <RotateCw className="size-3.5" aria-hidden="true" />
        </ActionButton>
      )}
      {at && <span className="ml-1 text-xs text-zinc-500">{timeAgo(at, now)}</span>}
    </div>
  );
}
