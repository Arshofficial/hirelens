"use client";

import { BrandMark } from "@hirelens/ui";
import { useEffect, useState } from "react";
import clsx from "clsx";
import { links } from "@/lib/links";
import { ThemeSwitch } from "./theme-switch";
import { Cta } from "./cta";

const NAV = [
  ["How it works", "#how"],
  ["Walkthrough", "#walkthrough"],
  ["Features", "#features"],
  ["Pricing", "#pricing"],
  ["FAQ", "#faq"],
] as const;

export function Header() {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 12);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  return (
    <header className={clsx("fixed inset-x-0 top-0 z-50 transition-[background-color,border-color,backdrop-filter] duration-300", scrolled ? "border-b border-border bg-[var(--glass)] backdrop-blur-xl" : "border-b border-transparent")}>
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-6 px-5 sm:px-8">
        <a href="#top" className="flex items-center gap-2.5 font-semibold tracking-tight" aria-label="Hirelens AI home">
          <BrandMark className="size-7" />
          Hirelens AI
        </a>
        <nav aria-label="Sections" className="hidden items-center gap-1 text-sm text-muted-foreground lg:flex">
          {NAV.map(([label, href]) => (
            <a key={href} href={href} className="rounded-full px-3 py-1.5 transition-colors hover:text-foreground">
              {label}
            </a>
          ))}
          <a href={links.docs} className="rounded-full px-3 py-1.5 transition-colors hover:text-foreground">Docs</a>
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <span className="hidden sm:block"><ThemeSwitch /></span>
          <a href={links.signin} className="hidden rounded-full px-3 py-1.5 text-sm text-muted-foreground hover:text-foreground sm:inline">Sign in</a>
          <Cta href={links.signup} className="h-9 whitespace-nowrap px-4">Try now FREE</Cta>
        </div>
      </div>
    </header>
  );
}
