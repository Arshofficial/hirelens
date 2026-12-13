"use client";

import { useEffect, useMemo, useState } from "react";

/** A first name we can guess from the email (utkarsh.u@… → Utkarsh); null when it doesn't look like a name. */
export function nameFromEmail(email: string | null): string | null {
  const first = email?.split("@")[0]?.split(/[._+\-\d]+/)[0] ?? "";
  if (!/^[a-z]{2,15}$/i.test(first)) return null;
  return first[0]!.toUpperCase() + first.slice(1).toLowerCase();
}

export function partOfDay(hour = new Date().getHours()): string {
  if (hour >= 5 && hour < 12) return "Good morning";
  if (hour >= 12 && hour < 17) return "Good afternoon";
  if (hour >= 17 && hour < 22) return "Good evening";
  return "Hello";
}

/**
 * Home heading: greets the user by name for the time of day, then types and deletes a couple of lines in turn.
 * Screen readers get one stable sentence; people who prefer reduced motion see the greeting without the animation.
 */
export function Greeting({ email, liveCount }: { email: string | null; liveCount: number | null }) {
  const name = nameFromEmail(email);
  const hello = `${partOfDay()}${name ? `, ${name}` : ""}.`;
  const lines = useMemo(
    () => [hello, "Which job are we chasing today?", liveCount ? `${liveCount.toLocaleString()} live jobs, ready when you are.` : "Tell me what you're looking for."],
    [hello, liveCount],
  );
  const [text, setText] = useState(hello);
  const [still, setStill] = useState(false);

  useEffect(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      setStill(true);
      setText(hello);
      return;
    }
    let line = 0;
    let shown = lines[0]!.length;
    let deleting = false;
    let timer: ReturnType<typeof setTimeout>;
    const step = () => {
      const full = lines[line]!;
      if (!deleting) {
        if (shown < full.length) {
          shown++;
          setText(full.slice(0, shown));
          timer = setTimeout(step, 45);
        } else {
          deleting = true;
          timer = setTimeout(step, 2600); // hold the full line
        }
      } else if (shown > 0) {
        shown--;
        setText(full.slice(0, shown));
        timer = setTimeout(step, 22);
      } else {
        deleting = false;
        line = (line + 1) % lines.length;
        timer = setTimeout(step, 300);
      }
    };
    setText(lines[0]!);
    deleting = true;
    timer = setTimeout(step, 2600);
    return () => clearTimeout(timer);
  }, [lines, hello]);

  return (
    <h1 className="text-2xl font-semibold tracking-tight sm:text-4xl" aria-label={`${hello} Which job are we chasing today?`}>
      <span aria-hidden="true" className="inline-block min-h-[2.5em] sm:min-h-[1.25em]">
        {text}
        {!still && <span className="ml-0.5 inline-block w-[2px] animate-pulse bg-zinc-300 align-[-0.1em]" style={{ height: "0.9em" }} />}
      </span>
    </h1>
  );
}
