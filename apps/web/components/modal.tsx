"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, X } from "lucide-react";

const CLOSE_MS = 260;
const reducedMotion = () => typeof window !== "undefined" && (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false);

/**
 * Native <dialog>: focus trapping and inert background come from the browser.
 * With onBack, the header shows "← <previous>" and Esc goes back one step instead of closing.
 */
export function Modal({
  open,
  title,
  onClose,
  onBack,
  backLabel,
  children,
  wide = true,
  scroll = true,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  onBack?: () => void;
  backLabel?: string;
  children: React.ReactNode;
  wide?: boolean;
  /** false when children are ModalPanes that scroll themselves. */
  scroll?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  // Opening fades and settles in; closing fades out before the dialog actually closes.
  const [shown, setShown] = useState(open);
  const [closing, setClosing] = useState(false);
  const last = useRef({ title, children });
  if (open) last.current = { title, children };
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open) {
      setClosing(false);
      setShown(true);
      if (!d.open) d.showModal();
      return;
    }
    if (!d.open) return;
    setClosing(true);
    const t = setTimeout(() => {
      d.close();
      setShown(false);
      setClosing(false);
    }, reducedMotion() ? 0 : CLOSE_MS);
    return () => clearTimeout(t);
  }, [open]);

  // Height changes (a pane loading, switching screens) ease instead of jumping.
  const frame = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = inner.current;
    if (!el || !shown) return;
    setHeight(el.offsetHeight);
    const ro = new ResizeObserver(() => setHeight(el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, [shown]);
  const view = open ? { title, children } : last.current;
  return (
    <dialog
      ref={ref}
      aria-label={view.title}
      data-closing={closing || undefined}
      onCancel={(e) => {
        // Esc: one step back when there's history, otherwise close.
        e.preventDefault();
        (onBack ?? onClose)();
      }}
      // A payment window lowers the dialog out of the top layer for a moment (data-paying): not a close.
      onClose={() => open && !ref.current?.dataset.paying && onClose()}
      onClick={(e) => e.target === ref.current && onClose()}
      className={`hl-modal hl-rim m-auto max-h-[92dvh] w-[calc(100vw-1rem)] sm:max-h-[88vh] sm:w-[94vw] ${wide ? "max-w-5xl" : "max-w-lg"} rounded-2xl bg-transparent p-0 text-card-foreground backdrop:bg-black/70 backdrop:backdrop-blur-sm`}
    >
      {shown && (
        <div ref={frame} className="hl-modal-frame overflow-hidden rounded-2xl" style={height === null ? undefined : { height }}>
        <div ref={inner} className="flex max-h-[92dvh] flex-col rounded-2xl bg-card sm:max-h-[88vh]">
          <header className="flex items-center justify-between gap-2 border-b px-2 py-2 sm:px-3">
            <div className="flex min-w-0 items-center gap-1">
              {onBack ? (
                <button
                  onClick={onBack}
                  aria-label={`Back${backLabel ? ` to ${backLabel}` : ""}`}
                  title="Back (Esc)"
                  className="flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1.5 text-sm text-zinc-300 hover:bg-accent hover:text-foreground"
                >
                  <ArrowLeft className="size-4" aria-hidden="true" />
                  <span className="hidden max-w-40 truncate sm:inline">{backLabel ?? "Back"}</span>
                </button>
              ) : null}
              <h2 className={`truncate text-sm font-semibold tracking-wide text-muted-foreground uppercase ${onBack ? "border-l border-white/10 pl-3" : "pl-2"}`}>{view.title}</h2>
            </div>
            <button onClick={onClose} aria-label="Close" title="Close all" className="shrink-0 rounded-md p-2 text-muted-foreground hover:bg-accent hover:text-foreground sm:p-1.5">
              <X className="size-4" aria-hidden="true" />
            </button>
          </header>
          {scroll ? <div className="overflow-y-auto overscroll-contain p-4 sm:p-5">{view.children}</div> : <div className="flex min-h-0 flex-1 flex-col">{view.children}</div>}
        </div>
        </div>
      )}
    </dialog>
  );
}

/**
 * One screen in the pop-up history. Inactive panes stay mounted (so their state survives) but hidden;
 * each keeps its own scroll position, restored when it comes back.
 */
export function ModalPane({ active, children }: { active: boolean; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const saved = useRef(0);
  useLayoutEffect(() => {
    if (active && ref.current) ref.current.scrollTop = saved.current;
  }, [active]);
  return (
    <div
      ref={ref}
      hidden={!active}
      aria-hidden={!active}
      onScroll={(e) => active && (saved.current = e.currentTarget.scrollTop)}
      className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5"
    >
      {children}
    </div>
  );
}
