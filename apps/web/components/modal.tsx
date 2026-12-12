"use client";

import { useEffect, useRef } from "react";
import { X } from "lucide-react";

/** Native <dialog>: focus trapping, Esc to close and inert background come from the browser. */
export function Modal({ open, title, onClose, children, wide = true }: { open: boolean; title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      className={`hl-rim m-auto max-h-[92dvh] w-[calc(100vw-1rem)] sm:max-h-[88vh] sm:w-[94vw] ${wide ? "max-w-5xl" : "max-w-lg"} rounded-2xl bg-transparent p-0 text-card-foreground backdrop:bg-black/70 backdrop:backdrop-blur-sm`}
    >
      {open && (
        <div className="flex max-h-[92dvh] flex-col rounded-2xl bg-card sm:max-h-[88vh]">
          <header className="flex items-center justify-between border-b px-4 py-3 sm:px-5">
            <h2 className="text-sm font-semibold tracking-wide text-muted-foreground uppercase">{title}</h2>
            <button onClick={onClose} aria-label="Close" className="rounded-md p-2 sm:p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground">
              <X className="size-4" aria-hidden="true" />
            </button>
          </header>
          <div className="overflow-y-auto overscroll-contain p-4 sm:p-5">{children}</div>
        </div>
      )}
    </dialog>
  );
}
