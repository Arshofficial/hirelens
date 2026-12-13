"use client";

import { useEffect, useState } from "react";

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

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** Greetings that fit this device's clock right now (hour and weekday). `n` is the name, or "" for none. */
export function greetingsFor(now: Date, name: string | null): string[] {
  const n = name ? `, ${name}` : "";
  const h = now.getHours();
  const day = DAYS[now.getDay()]!;
  const weekend = day === "Saturday" || day === "Sunday";
  const out: string[] = [];
  if (h >= 0 && h < 4) out.push(`Burning the midnight oil${n}?`, `Late night${n}? Let's make it count.`, `Still up${n}?`);
  else if (h >= 4 && h < 7) out.push(`Up early${n}?`, `Early start${n}. Nice.`, `Good morning${n}.`);
  else if (h < 12) out.push(`Good morning${n}.`, `Morning${n}. Coffee and job hunting?`, `Fresh start${n}.`);
  else if (h < 14) out.push(`Good afternoon${n}.`, `Lunch-break job hunt${n}?`);
  else if (h < 17) out.push(`Good afternoon${n}.`, `Afternoon${n}. Let's find your next role.`);
  else if (h < 21) out.push(`Good evening${n}.`, `Evening${n}. Winding down or gearing up?`);
  else out.push(`Good evening${n}.`, `Late evening${n}? Let's get one more application out.`, `Night owl${n}?`);
  if (weekend) out.push(`Happy ${day}${n}.`, `Weekend job hunt${n}? Respect.`);
  else if (day === "Monday") out.push(`Happy Monday${n}. New week, new openings.`);
  else if (day === "Friday") out.push(`Happy Friday${n}.`);
  out.push(`Welcome back${n}.`, `Hey there${n}.`);
  return out;
}

/**
 * Home heading: greets the user by name for this device's time of day, then types and deletes a few lines in
 * turn. Everything is chosen on the device when the page opens (not at build time), so each person and
 * moment gets a different mix. Screen readers get one stable sentence; reduced-motion users see one line.
 */
export function Greeting({ email, liveCount, missedReferral = false }: { email: string | null; liveCount: number | null; missedReferral?: boolean }) {
  const name = nameFromEmail(email);
  const [lines, setLines] = useState<string[] | null>(null);
  const [text, setText] = useState("");
  const [still, setStill] = useState(false);

  // Pick the lines on the device, after it renders (the page itself is built ahead of time).
  useEffect(() => {
    const now = new Date();
    const options = greetingsFor(now, name);
    // Seeded by the clock, so two devices (or two visits) rarely start with the same greeting.
    const pick = options[(now.getMinutes() * 7 + now.getSeconds() + now.getMilliseconds()) % options.length]!;
    const rest = [
      "Which job are we chasing today?",
      liveCount ? `${liveCount.toLocaleString()} live jobs, ready when you are.` : "Tell me what you're looking for.",
      ...(missedReferral ? ["Missed the referral discount? We've got you covered: you still have 3 free tries."] : []),
    ];
    setLines([pick, ...rest]);
  }, [name, liveCount, missedReferral]);

  useEffect(() => {
    if (!lines) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      setStill(true);
      setText(lines[0]!);
      return;
    }
    // Start typing straight away, from the first character.
    let line = 0;
    let shown = 0;
    let deleting = false;
    let timer: ReturnType<typeof setTimeout>;
    const step = () => {
      const full = lines[line]!;
      if (!deleting) {
        if (shown < full.length) {
          shown++;
          setText(full.slice(0, shown));
          timer = setTimeout(step, 38 + Math.random() * 30); // a human typing rhythm
        } else {
          deleting = true;
          timer = setTimeout(step, 2400);
        }
      } else if (shown > 0) {
        shown--;
        setText(full.slice(0, shown));
        timer = setTimeout(step, 18);
      } else {
        deleting = false;
        line = (line + 1) % lines.length;
        timer = setTimeout(step, 350);
      }
    };
    setText("");
    timer = setTimeout(step, 120);
    return () => clearTimeout(timer);
  }, [lines]);

  const label = `${lines?.[0] ?? `${partOfDay()}${name ? `, ${name}` : ""}.`} Which job are we chasing today?`;
  return (
    <h1 className="text-2xl font-semibold tracking-tight sm:text-4xl" aria-label={label}>
      <span aria-hidden="true" className="inline-block min-h-[2.5em] sm:min-h-[1.25em]">
        {text}
        {!still && <span className="ml-0.5 inline-block w-[2px] animate-pulse bg-zinc-300 align-[-0.1em]" style={{ height: "0.9em" }} />}
      </span>
    </h1>
  );
}
