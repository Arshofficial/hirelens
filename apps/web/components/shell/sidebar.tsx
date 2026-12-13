"use client";

import { BrandMark } from "@/components/brand-mark";
import { useEffect, useMemo, useState } from "react";
import { LogIn, LogOut, PanelLeft, Search, SquarePen, Trash2, X } from "lucide-react";
import { cn } from "@/lib/utils";

export type NavItem = { icon: typeof SquarePen; label: string; onClick: () => void; shortcut?: string };
export type ChatSummary = { id: string; title: string };

const isMac = () => typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

/**
 * Collapsible sidebar. Collapsed: icon rail. Expanded: labels, recent chats, account.
 * Toggle with the button or Shift+Cmd+S (Shift+Ctrl+S on Windows/Linux). On small screens it
 * opens as an overlay drawer.
 */
export function Sidebar({
  open,
  onToggle,
  items,
  chats,
  activeChatId,
  onSelectChat,
  onDeleteChat,
  account,
}: {
  open: boolean;
  onToggle: () => void;
  items: NavItem[];
  chats: ChatSummary[];
  activeChatId: string;
  onSelectChat: (id: string) => void;
  onDeleteChat: (id: string) => void;
  account: { initial: string; name: string; subtitle: string; onSignOut?: () => void; onSignIn?: () => void };
}) {
  const [searching, setSearching] = useState(false);
  const [filter, setFilter] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [mac, setMac] = useState(false);
  useEffect(() => setMac(isMac()), []);
  const shortcut = mac ? "⇧⌘S" : "Shift+Ctrl+S";

  const visible = useMemo(() => {
    const f = filter.trim().toLowerCase();
    const list = f ? chats.filter((c) => c.title.toLowerCase().includes(f)) : chats;
    return showAll || f ? list : list.slice(0, 10);
  }, [chats, filter, showAll]);

  return (
    <>
      {/* mobile backdrop */}
      {open && <button aria-label="Close sidebar" className="fixed inset-0 z-30 bg-black/70 backdrop-blur-sm md:hidden" onClick={onToggle} />}
      <aside
        aria-label="Sidebar"
        className={cn(
          "z-40 flex shrink-0 flex-col border-r border-white/5 bg-black/80 backdrop-blur transition-[width] duration-200",
          open ? "fixed inset-y-0 left-0 w-[85vw] max-w-72 md:relative md:w-64" : "relative hidden w-14 md:flex",
        )}
      >
        {/* header */}
        <div className={cn("flex items-center gap-1 px-2 pt-3 pb-2", open ? "justify-between" : "flex-col")}>
          {open ? (
            <span className="flex items-center gap-2 px-2 font-semibold tracking-tight">
              <BrandMark className="size-7" />
              HireLens
            </span>
          ) : null}
          <div className={cn("flex items-center gap-1", !open && "flex-col")}>
            {open && (
              <button
                onClick={() => setSearching((s) => !s)}
                aria-label="Search chats"
                aria-pressed={searching}
                className="rounded-lg p-2 text-zinc-400 hover:bg-white/10 hover:text-white"
              >
                <Search className="size-4" aria-hidden="true" />
              </button>
            )}
            <span className="group relative">
              <button
                onClick={(e) => {
                  onToggle();
                  // Mouse clicks shouldn't leave the button highlighted; keyboard focus stays for a11y.
                  if (e.detail > 0) e.currentTarget.blur();
                }}
                aria-label={`${open ? "Close" : "Open"} sidebar (${shortcut})`}
                aria-expanded={open}
                aria-keyshortcuts={mac ? "Shift+Meta+S" : "Shift+Control+S"}
                className={cn("rounded-lg text-zinc-400 hover:bg-white/10 hover:text-white", open ? "p-2" : "p-1.5")}
              >
                {open ? (
                  <PanelLeft className="size-5" aria-hidden="true" />
                ) : (
                  // Collapsed: the logo stands in for the toggle; hovering shows the panel icon (like Claude's sidebar).
                  <span className="relative block size-7">
                    <BrandMark className="size-7 transition-opacity group-hover:opacity-0 group-has-[:focus-visible]:opacity-0" />
                    <PanelLeft className="absolute inset-0 m-auto size-5 opacity-0 transition-opacity group-hover:opacity-100 group-has-[:focus-visible]:opacity-100" aria-hidden="true" />
                  </span>
                )}
              </button>
              <span
                role="tooltip"
                className="pointer-events-none absolute top-1/2 left-full z-50 ml-2 hidden -translate-y-1/2 items-center gap-2 rounded-full bg-zinc-800 px-3 py-1.5 text-xs whitespace-nowrap text-zinc-100 shadow-lg group-hover:flex group-has-[:focus-visible]:flex"
              >
                Toggle sidebar <kbd className="rounded-full bg-zinc-700 px-1.5 py-0.5 font-sans text-[11px]">{shortcut}</kbd>
              </span>
            </span>
          </div>
        </div>

        {open && searching && (
          <div className="relative px-3 pb-2">
            <label htmlFor="chat-filter" className="sr-only">
              Search your chats
            </label>
            <input
              id="chat-filter"
              autoFocus
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Search chats…"
              className="w-full rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 pr-8 text-sm placeholder:text-zinc-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            {filter && (
              <button aria-label="Clear search" onClick={() => setFilter("")} className="absolute top-1.5 right-5 text-zinc-400 hover:text-white">
                <X className="size-4" aria-hidden="true" />
              </button>
            )}
          </div>
        )}

        {/* primary nav */}
        <nav aria-label="Main" className={cn("flex flex-col gap-0.5 px-2", !open && "items-center")}>
          {items.map((it) => (
            <button
              key={it.label}
              onClick={(e) => {
                it.onClick();
                if (e.detail > 0) e.currentTarget.blur();
                // Phones: the drawer covers the screen, so close it once something is picked.
                if (open && window.innerWidth < 768) onToggle();
              }}
              title={open ? undefined : it.label}
              aria-label={it.label}
              className={cn("flex items-center gap-3 rounded-lg text-sm text-zinc-300 hover:bg-white/10 hover:text-white", open ? "px-2.5 py-2" : "p-2.5")}
            >
              <it.icon className="size-[18px] shrink-0" aria-hidden="true" />
              {open && <span className="flex-1 text-left">{it.label}</span>}
              {open && it.shortcut && <kbd className="text-[11px] text-zinc-500">{it.shortcut}</kbd>}
            </button>
          ))}
        </nav>

        {/* recents */}
        {open && (
          <section aria-labelledby="recents-h" className="mt-5 flex min-h-0 flex-1 flex-col px-2">
            <h2 id="recents-h" className="px-2.5 pb-1 text-xs font-medium text-zinc-500">
              Recents
            </h2>
            <ul className="min-h-0 flex-1 space-y-0.5 overflow-y-auto">
              {visible.length === 0 && <li className="px-2.5 py-1.5 text-sm text-zinc-500">{filter ? "No chats match" : "No chats yet"}</li>}
              {visible.map((c) => (
                <li key={c.id} className="group relative">
                  <button
                    onClick={() => onSelectChat(c.id)}
                    aria-current={c.id === activeChatId ? "true" : undefined}
                    className={cn(
                      "w-full truncate rounded-lg px-2.5 py-1.5 pr-8 text-left text-sm text-zinc-300 hover:bg-white/10 hover:text-white",
                      c.id === activeChatId && "bg-white/10 text-white",
                    )}
                  >
                    {c.title}
                  </button>
                  <button
                    onClick={() => onDeleteChat(c.id)}
                    aria-label={`Delete chat: ${c.title}`}
                    className="absolute top-1.5 right-1.5 rounded p-0.5 text-zinc-500 opacity-0 group-hover:opacity-100 hover:text-red-300 focus:opacity-100"
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                  </button>
                </li>
              ))}
              {!filter && !showAll && chats.length > 10 && (
                <li>
                  <button onClick={() => setShowAll(true)} className="px-2.5 py-1.5 text-sm text-zinc-400 hover:text-white">
                    Show more
                  </button>
                </li>
              )}
            </ul>
          </section>
        )}

        {/* account */}
        <div className={cn("mt-auto flex items-center gap-2 border-t border-white/5 p-2", !open && "flex-col")}>
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-fuchsia-500 to-violet-500 text-xs font-semibold text-white" aria-hidden="true">
            {account.initial}
          </span>
          {open && (
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm text-zinc-100">{account.name}</span>
              <span className="block truncate text-xs text-zinc-400">{account.subtitle}</span>
            </span>
          )}
          {account.onSignOut ? (
            <button onClick={account.onSignOut} aria-label="Sign out" title="Sign out" className="rounded-lg p-2 text-zinc-400 hover:bg-white/10 hover:text-white">
              <LogOut className="size-4" aria-hidden="true" />
            </button>
          ) : account.onSignIn ? (
            <button onClick={account.onSignIn} aria-label="Sign in" title="Sign in" className="rounded-lg p-2 text-zinc-400 hover:bg-white/10 hover:text-white">
              <LogIn className="size-4" aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </aside>
    </>
  );
}

