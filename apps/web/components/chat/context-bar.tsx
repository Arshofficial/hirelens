"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, ExternalLink, FileText, FolderOpen, Loader2, MapPin, Paperclip, RefreshCw } from "lucide-react";
import type { DocumentDto, HomeDto } from "@hirelens/shared";
import { COUNTRIES } from "@/lib/home";
import { cn } from "@/lib/utils";

/** Small popover menu anchored above its trigger; closes on outside click or Escape. */
function useMenu() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return { open, setOpen, ref };
}

const item = "flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm text-zinc-200 hover:bg-white/10 disabled:opacity-50";
const panel = "absolute bottom-full left-0 z-30 mb-2 w-64 rounded-xl border border-white/10 bg-zinc-900/95 p-1.5 shadow-2xl backdrop-blur";

/**
 * Above the message box: the active resume (click → view / replace / manage) and where the user
 * works from (click → change), which decides which jobs come first.
 */
export function ContextBar({
  resume,
  home,
  homeChoice,
  onView,
  onReplace,
  onManage,
  onChooseHome,
}: {
  resume: DocumentDto | null;
  home: HomeDto | null;
  homeChoice: string | null;
  onView: () => Promise<void>;
  onReplace: () => void;
  onManage: () => void;
  onChooseHome: (code: string | null) => void;
}) {
  const r = useMenu();
  const h = useMenu();
  const [opening, setOpening] = useState(false);
  const [viewError, setViewError] = useState<string | null>(null);
  if (!resume && !home) return null;

  const from = home?.from === "choice" ? "your choice" : home?.from === "resume" ? "from your resume" : "from your device";
  return (
    <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-400" aria-live="polite">
      {resume && (
        <div className="relative min-w-0" ref={r.ref}>
          <button
            onClick={() => r.setOpen((o) => !o)}
            aria-haspopup="menu"
            aria-expanded={r.open}
            className="flex max-w-full items-center gap-1.5 rounded-md px-1.5 py-1 hover:bg-white/10 hover:text-zinc-200"
          >
            <Paperclip className="size-3 shrink-0" aria-hidden="true" />
            <span className="truncate">
              Resume: <span className="text-zinc-200">{resume.title}</span>
            </span>
            <span className="shrink-0">
              ·{" "}
              {resume.status === "pending" ? (
                "processing…"
              ) : resume.status === "failed" ? (
                <span className="text-red-300">couldn&apos;t be read</span>
              ) : (
                <span className="text-emerald-300">ready</span>
              )}
            </span>
            <ChevronDown className="size-3 shrink-0" aria-hidden="true" />
          </button>
          {r.open && (
            <div role="menu" className={panel}>
              <p className="flex items-center gap-2 px-3 pt-1.5 pb-2 text-xs text-zinc-500">
                <FileText className="size-3.5" aria-hidden="true" /> <span className="truncate">{resume.title}</span>
              </p>
              <button
                role="menuitem"
                className={item}
                disabled={opening}
                onClick={async () => {
                  setOpening(true);
                  setViewError(null);
                  try {
                    await onView();
                    r.setOpen(false);
                  } catch (e) {
                    setViewError((e as Error).message || "Couldn't open the file");
                  } finally {
                    setOpening(false);
                  }
                }}
              >
                {opening ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <ExternalLink className="size-4" aria-hidden="true" />} View resume
                <span className="ml-auto text-[11px] text-zinc-500">new tab</span>
              </button>
              <button
                role="menuitem"
                className={item}
                onClick={() => {
                  r.setOpen(false);
                  onReplace();
                }}
              >
                <RefreshCw className="size-4" aria-hidden="true" /> Replace resume
              </button>
              <button
                role="menuitem"
                className={item}
                onClick={() => {
                  r.setOpen(false);
                  onManage();
                }}
              >
                <FolderOpen className="size-4" aria-hidden="true" /> Manage in Documents
              </button>
              {viewError && <p className="px-3 py-1.5 text-xs text-red-300">{viewError}</p>}
            </div>
          )}
        </div>
      )}

      {home && (
        <div className="relative" ref={h.ref}>
          <button
            onClick={() => h.setOpen((o) => !o)}
            aria-haspopup="listbox"
            aria-expanded={h.open}
            title={`Jobs you can take from ${home.name} are shown first (${from})`}
            className="flex items-center gap-1.5 rounded-md px-1.5 py-1 hover:bg-white/10 hover:text-zinc-200"
          >
            <MapPin className="size-3" aria-hidden="true" />
            <span>
              Jobs for <span className="text-zinc-200">{home.name.replace(/^the /, "")}</span>
            </span>
            <ChevronDown className="size-3" aria-hidden="true" />
          </button>
          {h.open && (
            <div className={cn(panel, "max-h-72 overflow-y-auto")} role="listbox" aria-label="Where you work from">
              <p className="px-3 pt-1.5 pb-2 text-xs text-zinc-500">
                Jobs you can take from here are shown first. Say &ldquo;open to relocate&rdquo; in chat to see jobs abroad equally.
              </p>
              <button role="option" aria-selected={!homeChoice} className={item} onClick={() => (onChooseHome(null), h.setOpen(false))}>
                Automatic <span className="ml-auto text-[11px] text-zinc-500">resume, then device</span>
              </button>
              {COUNTRIES.map(([code, name]) => (
                <button
                  key={code}
                  role="option"
                  aria-selected={homeChoice === code}
                  className={cn(item, homeChoice === code && "bg-white/10")}
                  onClick={() => (onChooseHome(code), h.setOpen(false))}
                >
                  {name}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
