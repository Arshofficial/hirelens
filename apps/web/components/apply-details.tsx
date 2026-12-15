"use client";

import { useEffect, useState } from "react";
import { Check, Loader2, Pencil } from "lucide-react";
import type { ApplyDetails } from "@hirelens/shared";
import { Button } from "@/components/ui/button";
import { ApiError, api } from "@/lib/api";
import { useSession } from "@/lib/session";

const FIELDS: { key: keyof ApplyDetails; label: string; placeholder: string; optional?: boolean; options?: string[] }[] = [
  { key: "city", label: "City you live in", placeholder: "e.g. Noida, India" },
  { key: "noticePeriod", label: "Notice period", placeholder: "e.g. 30 days" },
  { key: "currentPay", label: "Current pay", placeholder: "e.g. 9.9 LPA" },
  { key: "expectedPay", label: "Expected pay", placeholder: "e.g. 18 LPA" },
  { key: "experience", label: "Total experience", placeholder: "e.g. 4 years 9 months" },
  { key: "workAuthorization", label: "Work authorization", placeholder: "e.g. Indian citizen, needs UK sponsorship, open to relocate" },
  { key: "currentCompany", label: "Current company (optional)", placeholder: "e.g. Varite India", optional: true },
  { key: "currentTitle", label: "Current job title (optional)", placeholder: "e.g. Software Developer", optional: true },
  { key: "workMode", label: "Preferred work mode (optional)", placeholder: "Any", optional: true, options: ["Remote", "Hybrid", "On-site", "Any"] },
  { key: "relocate", label: "Open to relocating? (optional)", placeholder: "Choose", optional: true, options: ["Yes", "No", "Within my country"] },
  { key: "website", label: "Portfolio or website (optional)", placeholder: "e.g. https://yourname.dev", optional: true },
];
const NEEDED = FIELDS.filter((f) => !f.optional);

/** The user's details for application forms: loaded once, editable in place. */
export function useApplyDetails() {
  const { auth } = useSession();
  const [details, setDetails] = useState<ApplyDetails | null>(null);
  useEffect(() => {
    let live = true;
    api<{ details: ApplyDetails }>(auth, "/v1/apply-details")
      .then((r) => live && setDetails(r.details))
      .catch(() => live && setDetails({}));
    return () => {
      live = false;
    };
  }, [auth]);
  return [details, setDetails] as const;
}

/** Details read from the latest resume, to pre-fill empty fields. */
export function useSuggestedDetails(enabled: boolean) {
  const { auth } = useSession();
  const [suggested, setSuggested] = useState<ApplyDetails | undefined>(undefined);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    api<{ details: ApplyDetails }>(auth, "/v1/apply-details/suggested")
      .then((r) => live && setSuggested(r.details))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [auth, enabled]);
  return suggested;
}

/**
 * "Details forms ask for": city, notice period, pay, experience, work rights. Typed once by the user, used to answer
 * application questions and fill forms. Never added to the resume.
 */
export function ApplyDetailsCard({
  details,
  onSaved,
  compact,
  suggested,
  onboarding,
  onSkip,
}: {
  details: ApplyDetails | null;
  onSaved: (d: ApplyDetails) => void;
  compact?: boolean;
  /** Read from the resume: fills empty fields, marked so the person checks them. */
  suggested?: ApplyDetails;
  /** Sign-up step: always open, with "Skip for now". */
  onboarding?: boolean;
  onSkip?: () => void;
}) {
  const { auth } = useSession();
  const missing = NEEDED.filter((f) => !details?.[f.key]).length;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<ApplyDetails>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = onboarding || editing || (!compact && details !== null && missing === NEEDED.length);
  useEffect(() => {
    const base = { ...(details ?? {}) };
    for (const [k, v] of Object.entries(suggested ?? {})) if (v && !base[k as keyof ApplyDetails]) base[k as keyof ApplyDetails] = v;
    setDraft(base);
  }, [details, suggested]);
  const fromResume = (k: keyof ApplyDetails) => Boolean(suggested?.[k]) && !details?.[k] && draft[k] === suggested?.[k];

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ details: ApplyDetails }>(auth, "/v1/apply-details", { method: "PUT", body: draft });
      onSaved(r.details);
      setEditing(false);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't save right now.");
    } finally {
      setBusy(false);
    }
  }

  if (details === null) return null;
  return (
    <section aria-label="Your details for application forms" className="space-y-2 rounded-xl border border-white/10 bg-white/[0.02] p-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-sm font-medium">{onboarding ? "A few details forms always ask for" : "Your details for application forms"}</p>
          <p className="text-xs text-zinc-500">
            {onboarding
              ? "Add them once and Hirelens AI fills them in every application. Some are read from your resume; check them."
              : missing
                ? `${missing} of ${NEEDED.length} missing. Forms ask for these; add them once and Hirelens AI uses them every time.`
                : "Used to answer form questions. Never added to your resume."}
          </p>
        </div>
        {!open && (
          <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
            <Pencil aria-hidden="true" /> {missing ? "Add" : "Edit"}
          </Button>
        )}
      </div>
      {!open && FIELDS.some((f) => details[f.key]) && (
        <dl className="grid gap-x-4 gap-y-1 text-xs sm:grid-cols-2">
          {FIELDS.filter((f) => details[f.key]).map((f) => (
            <div key={f.key} className="flex gap-1.5">
              <dt className="text-zinc-500">{f.label}:</dt>
              <dd className="text-zinc-200">{details[f.key]}</dd>
            </div>
          ))}
        </dl>
      )}
      {open && (
        <form
          className="grid gap-2 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          {FIELDS.map((f) => (
            <label key={f.key} className="grid gap-1 text-xs text-zinc-400">
              <span className="flex items-center gap-1.5">
                {f.label}
                {fromResume(f.key) && <span className="rounded-full bg-sky-500/15 px-1.5 text-[10px] text-sky-200">from your resume</span>}
              </span>
              {f.options ? (
                <select
                  value={draft[f.key] ?? ""}
                  onChange={(e) => setDraft((d) => ({ ...d, [f.key]: e.target.value }))}
                  className="rounded-md border border-white/10 bg-white/5 px-2 py-1.5 text-sm text-zinc-100 outline-none focus:border-white/30"
                >
                  <option value="">{f.placeholder}</option>
                  {f.options.map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  value={draft[f.key] ?? ""}
                  onChange={(e) => setDraft((d) => ({ ...d, [f.key]: e.target.value }))}
                  placeholder={f.placeholder}
                  maxLength={f.key === "workAuthorization" ? 120 : f.key === "website" ? 200 : 80}
                  className="rounded-md border border-white/10 bg-white/5 px-2 py-1.5 text-sm text-zinc-100 outline-none focus:border-white/30"
                />
              )}
            </label>
          ))}
          <div className="flex items-center gap-2 sm:col-span-2">
            <Button size="sm" type="submit" disabled={busy}>
              {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Check aria-hidden="true" />} Save
            </Button>
            {editing && !onboarding && (
              <Button size="sm" variant="ghost" type="button" onClick={() => setEditing(false)}>
                Cancel
              </Button>
            )}
            {onboarding && onSkip && (
              <Button size="sm" variant="ghost" type="button" onClick={onSkip}>
                Skip for now
              </Button>
            )}
            {error && <span className="text-xs text-red-300">{error}</span>}
          </div>
        </form>
      )}
    </section>
  );
}
