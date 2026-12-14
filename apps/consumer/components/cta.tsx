import clsx from "clsx";
import type { ReactNode } from "react";

/** Links styled as buttons. `primary` carries the app's rim light. */
export function Cta({ href, children, variant = "primary", className, external }: { href: string; children: ReactNode; variant?: "primary" | "ghost"; className?: string; external?: boolean }) {
  return (
    <a
      href={href}
      {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      className={clsx(
        "inline-flex h-11 items-center justify-center gap-2 rounded-full px-5 text-sm font-medium transition-[transform,background-color,color] duration-200 active:scale-[0.98]",
        variant === "primary"
          ? "hl-rim bg-cta text-cta-foreground hover:opacity-95 [--hl-r:999px]"
          : "border border-border bg-[var(--glass)] text-foreground backdrop-blur hover:bg-accent",
        className,
      )}
    >
      {children}
    </a>
  );
}
