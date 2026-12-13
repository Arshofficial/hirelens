"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight, Check, ClipboardCopy, Download, ExternalLink, Laptop, Link2, Loader2, Smartphone, Sparkles } from "lucide-react";
import type { AiProvider, ApplicationDto, StartApplyAiDto } from "@hirelens/shared";
import { scoreTone } from "@/components/score";
import { ErrorState, LoadingState } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ApiError, api } from "@/lib/api";
import { detectDevice, type DeviceKind } from "@/lib/device";
import { useSession } from "@/lib/session";
import { copyText, cn } from "@/lib/utils";

const AI: Record<AiProvider, { name: string; maker: string }> = {
  anthropic: { name: "Claude", maker: "Anthropic" },
  openai: { name: "ChatGPT", maker: "OpenAI" },
};

type Step = "pick" | "open" | "copy" | "paste" | "done";

/**
 * Apply with AI. HireLens writes a job-specific prompt; the user runs it in their own Claude or ChatGPT.
 * Their AI tailors the resume and returns a one-time code, which links the application to the tracker.
 */
export function ApplyWithAi({
  postingId,
  resumeId,
  applicationId,
  onNeedResume,
  onOpenTracker,
  onOpenReport,
}: {
  postingId: string;
  resumeId: string | null;
  /** Open an existing Apply-with-AI application at its last step (from the tracker). */
  applicationId?: string;
  onNeedResume: () => void;
  onOpenTracker: () => void;
  onOpenReport: (id: string) => void;
}) {
  const { auth } = useSession();
  const [device, setDevice] = useState<DeviceKind>("computer");
  useEffect(() => setDevice(detectDevice()), []);
  const [step, setStep] = useState<Step>(applicationId ? "done" : "pick");
  const [provider, setProvider] = useState<AiProvider | null>(null);
  const [started, setStarted] = useState<StartApplyAiDto | null>(null);
  const [startError, setStartError] = useState<ApiError | null>(null);
  const [opened, setOpened] = useState<boolean | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [confirmError, setConfirmError] = useState<ApiError | null>(null);
  const [app, setApp] = useState<ApplicationDto | null>(null);
  const [loadError, setLoadError] = useState<ApiError | null>(null);
  const startReq = useRef<Promise<StartApplyAiDto> | null>(null);
  const ai = provider ? AI[provider] : null;

  // Opened from the tracker: load the application.
  useEffect(() => {
    if (!applicationId) return;
    api<{ application: ApplicationDto }>(auth, `/v1/applications/${applicationId}`)
      .then((r) => {
        setApp(r.application);
        setProvider(r.application.provider);
      })
      .catch(setLoadError);
  }, [applicationId, auth]);

  function start(p: AiProvider, d: DeviceKind) {
    if (!resumeId) return onNeedResume();
    setStartError(null);
    setStarted(null);
    const req = api<StartApplyAiDto>(auth, "/v1/apply-ai/start", { body: { postingId, resumeId, provider: p, device: d } });
    startReq.current = req;
    req.then((r) => startReq.current === req && setStarted(r)).catch((e: ApiError) => startReq.current === req && setStartError(e));
  }

  function pick(p: AiProvider) {
    if (!resumeId) return onNeedResume();
    setProvider(p);
    // Open the AI inside this click so the browser allows the new tab. On phones the link opens the app if installed.
    const url = p === "anthropic" ? "https://claude.ai/new" : "https://chatgpt.com/";
    const tab = window.open(url, "_blank");
    if (tab) tab.opener = null;
    setOpened(tab !== null);
    start(p, device);
    setStep("open");
  }

  async function copyPrompt() {
    const prompt = started?.prompt ?? (await startReq.current?.catch(() => null))?.prompt;
    if (!prompt) return;
    await copyText(prompt);
    setCopied(true);
    setTimeout(() => setStep((s) => (s === "copy" ? "paste" : s)), 2500);
  }

  async function confirm() {
    setConfirmError(null);
    setConfirming(true);
    try {
      const r = await api<{ application: ApplicationDto }>(auth, "/v1/apply-ai/confirm", { body: { applicationId: started?.application.id, text: confirmText } });
      setApp(r.application);
      setStep("done");
    } catch (e) {
      setConfirmError(e as ApiError);
    } finally {
      setConfirming(false);
    }
  }

  if (!resumeId && !applicationId) {
    return (
      <Intro>
        <p className="text-sm text-muted-foreground">Apply with AI tailors your resume to this job, so it needs your resume first.</p>
        <Button onClick={onNeedResume}>Attach your resume</Button>
      </Intro>
    );
  }

  return (
    <div className="mx-auto max-w-xl space-y-5">
      <Steps step={step} />

      {step === "pick" && (
        <Intro>
          <p className="text-sm text-muted-foreground">
            Use your own Claude or ChatGPT account. HireLens gives it a prompt for this job; it tailors your resume and helps you apply. HireLens never sees your AI chat.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            {(Object.keys(AI) as AiProvider[]).map((p) => (
              <button
                key={p}
                onClick={() => pick(p)}
                className="hl-rim group flex flex-col items-start gap-1 rounded-xl border bg-background/40 p-4 text-left transition hover:bg-accent"
              >
                <span className="text-lg font-semibold">{AI[p].name}</span>
                <span className="text-xs text-muted-foreground">by {AI[p].maker} · uses your plan</span>
                <span className="mt-2 flex items-center gap-1 text-sm text-zinc-300 group-hover:text-white">
                  Use {AI[p].name} <ArrowRight className="size-3.5" aria-hidden="true" />
                </span>
              </button>
            ))}
          </div>
          <DeviceLine device={device} onChange={setDevice} />
        </Intro>
      )}

      {step === "open" && ai && (
        <section className="space-y-4">
          <h3 className="text-lg font-semibold">Start a new chat in {ai.name}</h3>
          <p className="text-sm text-muted-foreground">
            {opened ? `${ai.name} opened in a new tab.` : `Your browser blocked the new tab.`} Prefer the {device === "computer" ? "desktop" : "phone"} app? Open it and start a new chat there instead.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" asChild>
              <a href={started?.openUrl ?? (provider === "anthropic" ? "https://claude.ai/new" : "https://chatgpt.com/")} target="_blank" rel="noopener noreferrer">
                Open {ai.name} <ExternalLink aria-hidden="true" />
              </a>
            </Button>
            {device === "computer" && (
              <Button variant="outline" asChild>
                <a href={started?.appUrl ?? (provider === "anthropic" ? "https://claude.com/download" : "https://chatgpt.com/download")} target="_blank" rel="noopener noreferrer">
                  Get the desktop app <Download aria-hidden="true" />
                </a>
              </Button>
            )}
          </div>
          <Button className="w-full sm:w-auto" onClick={() => setStep("copy")}>
            I&apos;m in a new chat <ArrowRight aria-hidden="true" />
          </Button>
          {startError && <ErrorState error={startError} onRetry={() => provider && start(provider, device)} />}
        </section>
      )}

      {(step === "copy" || step === "paste") && ai && (
        <section className="space-y-4">
          <h3 className="text-lg font-semibold">{step === "copy" ? "Copy your prompt" : `Paste the link code from ${ai.name}`}</h3>
          {startError ? (
            <ErrorState error={startError} onRetry={() => provider && start(provider, device)} />
          ) : (
            <Button
              className={cn("h-12 w-full text-base", copied && "bg-emerald-600 text-white hover:bg-emerald-600")}
              disabled={!started}
              aria-busy={!started}
              onClick={() => void copyPrompt()}
            >
              {!started ? <Loader2 className="animate-spin" aria-hidden="true" /> : copied ? <Check aria-hidden="true" /> : <ClipboardCopy aria-hidden="true" />}
              {!started ? "Preparing your prompt…" : copied ? `Prompt copied — paste it into ${ai.name}` : "Copy prompt"}
            </Button>
          )}
          {step === "copy" && (
            <p className="text-sm text-muted-foreground">
              It&apos;s written for this job and your resume. Paste it as the first message of the new chat and send.
            </p>
          )}
          {step === "paste" && (
            <div className="space-y-3 rounded-xl border bg-background/40 p-4">
              <p className="text-sm text-muted-foreground">
                {device === "phone"
                  ? `${ai.name} replies first with a short block that starts “HireLens application link”. Copy that block and paste it here.`
                  : `${ai.name} writes your tailored resume, then a short block that starts “HireLens application link”. Copy that block and paste it here.`}
              </p>
              <label htmlFor="hl-apply-confirm" className="sr-only">
                Link code from {ai.name}
              </label>
              <Textarea
                id="hl-apply-confirm"
                rows={4}
                value={confirmText}
                onChange={(e) => setConfirmText(e.target.value)}
                placeholder={"HireLens application link\nCode: HLA-XXXX-XXXX\n…"}
                className="font-mono text-sm"
              />
              <Button onClick={() => void confirm()} disabled={confirming || confirmText.trim().length < 8} aria-busy={confirming}>
                {confirming ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Link2 aria-hidden="true" />} Link to my tracker
              </Button>
              {confirmError && <ErrorState error={confirmError} />}
            </div>
          )}
        </section>
      )}

      {step === "done" &&
        (loadError ? (
          <ErrorState error={loadError} />
        ) : !app ? (
          <LoadingState label="Loading…" rows={2} />
        ) : (
          <Done app={app} device={device} aiName={app.provider ? AI[app.provider].name : "your AI"} onChange={setApp} onOpenTracker={onOpenTracker} onOpenReport={onOpenReport} />
        ))}
    </div>
  );
}

function Intro({ children }: { children: React.ReactNode }) {
  return (
    <section className="space-y-4">
      <h3 className="flex items-center gap-2 text-lg font-semibold">
        <Sparkles className="size-4" aria-hidden="true" /> Apply with AI
      </h3>
      {children}
    </section>
  );
}

const STEP_LABELS: [Step, string][] = [
  ["pick", "Choose AI"],
  ["open", "Open chat"],
  ["copy", "Copy prompt"],
  ["paste", "Link code"],
  ["done", "Apply"],
];
function Steps({ step }: { step: Step }) {
  const at = STEP_LABELS.findIndex(([s]) => s === step);
  return (
    <ol className="flex gap-1" aria-label="Progress">
      {STEP_LABELS.map(([s, label], i) => (
        <li key={s} className="flex-1" aria-current={i === at ? "step" : undefined}>
          <span className={cn("block h-1 rounded-full", i <= at ? "bg-white" : "bg-white/15")} />
          <span className={cn("mt-1 hidden text-[11px] sm:block", i === at ? "text-white" : "text-muted-foreground")}>{label}</span>
        </li>
      ))}
    </ol>
  );
}

function DeviceLine({ device, onChange }: { device: DeviceKind; onChange: (d: DeviceKind) => void }) {
  const other: DeviceKind = device === "computer" ? "phone" : "computer";
  const Icon = device === "computer" ? Laptop : Smartphone;
  return (
    <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
      <Icon className="size-3.5" aria-hidden="true" />
      {device === "computer" ? "On a computer: your AI can fill in the application with you." : "On a phone: your AI gives you a tailored resume and the apply link."}
      <button className="underline underline-offset-2 hover:text-white" onClick={() => onChange(other)}>
        I&apos;m on a {other}
      </button>
    </p>
  );
}

/** Linked: next steps in the user's AI, plus HireLens's own check of the tailored resume. */
function Done({
  app,
  device,
  aiName,
  onChange,
  onOpenTracker,
  onOpenReport,
}: {
  app: ApplicationDto;
  device: DeviceKind;
  aiName: string;
  onChange: (a: ApplicationDto) => void;
  onOpenTracker: () => void;
  onOpenReport: (id: string) => void;
}) {
  const { auth } = useSession();
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  // Poll while HireLens re-scores the tailored resume.
  useEffect(() => {
    if (!app.rescoring) return;
    const t = setTimeout(() => api<{ application: ApplicationDto }>(auth, `/v1/applications/${app.id}`).then((r) => onChange(r.application)).catch(setError), 2000);
    return () => clearTimeout(t);
  }, [app, auth, onChange]);

  async function rescore() {
    setError(null);
    setSending(true);
    try {
      const r = await api<{ application: ApplicationDto }>(auth, `/v1/applications/${app.id}/tailored`, { body: { text } });
      onChange(r.application);
      setText("");
    } catch (e) {
      setError(e as ApiError);
    } finally {
      setSending(false);
    }
  }

  const failed = app.tailored && !app.rescoring && app.tailoredScore === null;
  return (
    <section className="space-y-5">
      <div className="flex items-start gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4">
        <Check className="mt-0.5 size-5 shrink-0 text-emerald-400" aria-hidden="true" />
        <div className="space-y-1">
          <p className="font-medium">
            In your tracker: {app.role} · {app.company}
          </p>
          <p className="text-sm text-zinc-300">
            {device === "phone"
              ? `Tell ${aiName} it's linked. It will give you the tailored resume and the apply link.`
              : `Tell ${aiName} it's linked. It will help fill in the application and ask you before submitting.`}
          </p>
          {app.jobUrl && (
            <a className="inline-flex items-center gap-1 text-sm underline underline-offset-2" href={app.jobUrl} target="_blank" rel="noopener noreferrer">
              Apply link <ExternalLink className="size-3" aria-hidden="true" />
            </a>
          )}
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 text-center">
        <Stat label="HireLens score, your resume" value={app.score} />
        <Stat label={`${aiName}'s estimate, tailored`} value={app.aiEstimate} note="not checked" />
        <Stat label="HireLens score, tailored" value={app.tailoredScore} busy={app.rescoring} />
      </div>

      <div className="space-y-3 rounded-xl border bg-background/40 p-4">
        <h4 className="font-medium">Check the tailored resume with HireLens</h4>
        <p className="text-sm text-muted-foreground">Paste the tailored resume from {aiName}. HireLens scores it against this job the same way it scored your original.</p>
        <label htmlFor="hl-tailored" className="sr-only">
          Tailored resume
        </label>
        <Textarea id="hl-tailored" rows={6} value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste the whole tailored resume here" className="text-sm" />
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={() => void rescore()} disabled={sending || app.rescoring || text.trim().length < 200} aria-busy={sending || app.rescoring}>
            {sending || app.rescoring ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Sparkles aria-hidden="true" />}
            {app.rescoring ? "Scoring… (about a minute)" : app.tailored ? "Score again" : "Score it"}
          </Button>
          {text.trim().length > 0 && text.trim().length < 200 && <span className="text-xs text-muted-foreground">Paste the whole resume, not a part.</span>}
          {app.tailoredReportId && (
            <button className="text-sm underline underline-offset-2" onClick={() => onOpenReport(app.tailoredReportId!)}>
              View tailored report
            </button>
          )}
        </div>
        {failed && <p className="text-sm text-amber-300">The last check didn&apos;t finish. Paste it again to retry.</p>}
        {error && <ErrorState error={error} />}
      </div>

      <Button variant="outline" onClick={onOpenTracker}>
        Open tracker
      </Button>
    </section>
  );
}

function Stat({ label, value, note, busy }: { label: string; value: number | null; note?: string; busy?: boolean }) {
  return (
    <div className="rounded-xl border bg-background/40 p-3">
      <div className={cn("text-2xl font-bold", value !== null && scoreTone(value))}>{busy ? <Loader2 className="mx-auto size-6 animate-spin" aria-label="Scoring" /> : (value ?? "—")}</div>
      <div className="mt-1 text-[11px] leading-tight text-muted-foreground">{label}</div>
      {note && value !== null && <div className="text-[10px] text-muted-foreground/70">{note}</div>}
    </div>
  );
}
