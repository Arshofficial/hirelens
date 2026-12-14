"use client";

import { Check, MoreHorizontal, Pencil, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

/**
 * One chat in Recents: open it, or use the "…" menu to rename or delete it.
 * The menu button is always visible on touch screens (no hover there) and on hover/focus with a mouse.
 */
export function ChatItem({
  id,
  title,
  active,
  onSelect,
  onRename,
  onDelete,
}: {
  id: string;
  title: string;
  active: boolean;
  onSelect: (id: string) => void;
  onRename: (id: string, title: string) => void;
  onDelete: (id: string) => void;
}) {
  const [menu, setMenu] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(title);
  const box = useRef<HTMLLIElement>(null);
  const input = useRef<HTMLInputElement>(null);

  // Close the menu on an outside tap/click or Escape.
  useEffect(() => {
    if (!menu) return;
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) {
        setMenu(false);
        setConfirm(false);
      }
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setMenu(false);
        setConfirm(false);
      }
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc, true);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc, true);
    };
  }, [menu]);

  useEffect(() => {
    if (editing) input.current?.select();
  }, [editing]);

  const save = () => {
    const t = draft.trim().slice(0, 80);
    if (t && t !== title) onRename(id, t);
    setEditing(false);
  };

  if (editing)
    return (
      <li ref={box} className="flex items-center gap-1 rounded-lg bg-white/10 px-1.5 py-1">
        <input
          ref={input}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") save();
            if (e.key === "Escape") {
              e.stopPropagation();
              setDraft(title);
              setEditing(false);
            }
          }}
          aria-label="Chat name"
          maxLength={80}
          className="min-w-0 flex-1 rounded bg-transparent px-1 py-0.5 text-sm text-white outline-none focus:ring-1 focus:ring-white/30"
        />
        <button type="button" onClick={save} aria-label="Save name" className="rounded p-1.5 text-zinc-300 hover:bg-white/10 hover:text-white">
          <Check className="size-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => {
            setDraft(title);
            setEditing(false);
          }}
          aria-label="Cancel rename"
          className="rounded p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </li>
    );

  return (
    <li ref={box} className="group relative">
      <button
        onClick={() => onSelect(id)}
        aria-current={active ? "true" : undefined}
        className={cn("w-full truncate rounded-lg px-2.5 py-1.5 pr-9 text-left text-sm text-zinc-300 hover:bg-white/10 hover:text-white", active && "bg-white/10 text-white")}
      >
        {title}
      </button>
      <button
        type="button"
        onClick={() => {
          setMenu((m) => !m);
          setConfirm(false);
        }}
        aria-label={`Options for chat: ${title}`}
        aria-haspopup="menu"
        aria-expanded={menu}
        className={cn(
          "absolute top-1/2 right-1 -translate-y-1/2 rounded-md p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white",
          // Touch screens have no hover: keep it visible there.
          "opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:focus:opacity-100",
          (menu || active) && "[@media(hover:hover)]:opacity-100",
        )}
      >
        <MoreHorizontal className="size-4" aria-hidden="true" />
      </button>
      {menu && (
        <div role="menu" aria-label={`Chat: ${title}`} className="hl-fade absolute top-full right-1 z-30 mt-1 w-44 overflow-hidden rounded-lg border border-white/10 bg-zinc-900 p-1 shadow-xl">
          {!confirm ? (
            <>
              <button
                role="menuitem"
                type="button"
                onClick={() => {
                  setMenu(false);
                  setDraft(title);
                  setEditing(true);
                }}
                className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-sm text-zinc-200 hover:bg-white/10"
              >
                <Pencil className="size-3.5" aria-hidden="true" /> Rename
              </button>
              <button
                role="menuitem"
                type="button"
                onClick={() => setConfirm(true)}
                className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-sm text-red-300 hover:bg-red-500/10"
              >
                <Trash2 className="size-3.5" aria-hidden="true" /> Delete
              </button>
            </>
          ) : (
            <div className="space-y-1.5 p-1.5">
              <p className="text-xs text-zinc-300">Delete this chat? This can&apos;t be undone.</p>
              <div className="flex gap-1.5">
                <button
                  role="menuitem"
                  type="button"
                  onClick={() => {
                    setMenu(false);
                    setConfirm(false);
                    onDelete(id);
                  }}
                  className="flex-1 rounded-md bg-red-500/80 px-2 py-1.5 text-xs font-medium text-white hover:bg-red-500"
                >
                  Delete
                </button>
                <button role="menuitem" type="button" onClick={() => setConfirm(false)} className="flex-1 rounded-md bg-white/10 px-2 py-1.5 text-xs text-zinc-200 hover:bg-white/15">
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </li>
  );
}
