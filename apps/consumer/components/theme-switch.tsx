"use client";

import { Contrast, Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";
import clsx from "clsx";

type Theme = "midnight" | "daylight" | "focus";
const THEMES: { id: Theme; label: string; Icon: typeof Moon }[] = [
  { id: "midnight", label: "Midnight", Icon: Moon },
  { id: "daylight", label: "Daylight", Icon: Sun },
  { id: "focus", label: "Focus (high contrast, still)", Icon: Contrast },
];

export function applyTheme(t: Theme) {
  const d = document.documentElement;
  d.dataset.theme = t;
  d.dataset.tone = t === "daylight" ? "light" : "dark";
  d.dataset.motion = t === "focus" ? "still" : "live";
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", t === "daylight" ? "#f6f6f8" : t === "focus" ? "#000000" : "#050507");
  try {
    localStorage.setItem("hirelens.theme", t);
  } catch {
    /* private mode: the choice just isn't remembered */
  }
}

export function ThemeSwitch({ className }: { className?: string }) {
  const [theme, setTheme] = useState<Theme>("midnight");
  useEffect(() => setTheme((document.documentElement.dataset.theme as Theme) || "midnight"), []);
  return (
    <div role="radiogroup" aria-label="Theme" className={clsx("inline-flex items-center gap-0.5 rounded-full border border-border bg-[var(--glass)] p-0.5 backdrop-blur", className)}>
      {THEMES.map(({ id, label, Icon }) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={theme === id}
          aria-label={label}
          title={label}
          onClick={() => {
            applyTheme(id);
            setTheme(id);
          }}
          className={clsx(
            "grid size-8 place-items-center rounded-full transition-colors duration-200",
            theme === id ? "bg-accent text-foreground" : "text-muted-foreground hover:text-foreground",
          )}
        >
          <Icon className="size-4" aria-hidden="true" />
        </button>
      ))}
    </div>
  );
}
