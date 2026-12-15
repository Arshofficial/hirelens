"use client";

import { AppScenes } from "@/components/app-scenes";
import { downloadsLabel, useApk } from "@/lib/apk";
import { useEffect, useRef, useState } from "react";
import { Check, ChevronRight, ClipboardCopy, Download, ExternalLink, Link2, Loader2, Smartphone, Sparkles, TriangleAlert, Wand2 } from "lucide-react";
import { applyFormUrl, originalScoresHigher, resumeHtml, type ApplyDetails, type ResumeStyle, type ApplicationDto, type ConnectorClient, type ConnectorStatusDto, type KitDto, type KitProgressDto, type KitStep } from "@hirelens/shared";
import { scoreTone } from "@/components/score";
import { LiveApply } from "@/components/chat/live-apply";
import { ErrorState } from "@/components/states";
import { PlansCard, useBilling } from "@/components/plans";
import { AiLogo } from "@/components/ai-logo";
import { Button } from "@/components/ui/button";
import { ApiError, api, openDocumentFile } from "@/lib/api";
import { detectDevice, detectPlatform, type DeviceKind, type Platform } from "@/lib/device";
import { fillPayload, plainChanges, withDetails } from "@/lib/fill-payload";
import { ApplyDetailsCard, useApplyDetails } from "@/components/apply-details";
import { appIntentUrl, isAndroidBrowser, keepJobSiteSignIns, nativeApplyBrowser } from "@/lib/native";
import { tellExtensionCurrent, useExtensionPresent } from "@/lib/extension";
import { whenOnline } from "@/lib/network";
import { chatGptPlusPrice } from "@/lib/plus-price";
import { useSession } from "@/lib/session";
import { cn, copyText } from "@/lib/utils";

/** The real steps the server runs; finished ones are saved, so a retry continues from the first unfinished one. */
const STEPS: { id: KitStep; label: string }[] = [
  { id: "job", label: "Reading the job" },
  { id: "resume", label: "Tailoring your resume" },
  { id: "note", label: "Writing your cover note and answers" },
  { id: "fit", label: "Checking your fit" },
];
const CLAUDE_ASK = "Use the Hirelens AI connector to open my application queue and help me apply to those jobs, one at a time.";
const CHATGPT_ASK = "Use the Hirelens AI app to open my application queue and help me apply to those jobs, one at a time.";

/**
 * Apply with AI, inside Hirelens AI: Hirelens AI writes the application kit (tailored resume, cover note, answers)
 * from the user's real resume. Then the user applies with ChatGPT or Claude (through the Hirelens AI connector, which can
 * fill the form and mark it applied), with ChatGPT, or themselves.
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
  applicationId?: string;
  onNeedResume: () => void;
  onOpenTracker: () => void;
  onOpenReport: (id: string) => void;
}) {
  const { auth } = useSession();
  const [device, setDevice] = useState<DeviceKind>("computer");
  useEffect(() => setDevice(detectDevice()), []);
  const [app, setApp] = useState<ApplicationDto | null>(null);
  const [kit, setKit] = useState<KitDto | null>(null);
  const [details, setDetails] = useApplyDetails();
  const [error, setError] = useState<ApiError | null>(null);
  const [progress, setProgress] = useState<KitProgressDto>({ done: [], next: "job" });
  const [nonce, setNonce] = useState(0);
  const [billing, reloadBilling] = useBilling();

  useEffect(() => {
    if (!applicationId && !resumeId) return;
    let cancelled = false;
    setError(null);
    setKit(null);
    void (async () => {
      try {
        if (applicationId) {
          const r = await api<{ application: ApplicationDto; kit: KitDto }>(auth, `/v1/applications/${applicationId}/kit`);
          if (!cancelled) {
            setApp(r.application);
            setKit(r.kit);
          }
          return;
        }
        // One step per request; the server saves each finished step, so after a failure "Try again"
        // (or the connection coming back) continues from the step that didn't finish.
        // Reading the job is instant on the server; show the step that's actually running.
        setProgress((p) => (p.done.includes("job") ? p : { done: ["job", ...p.done], next: p.next === "job" ? "resume" : p.next }));
        for (let i = 0; i < STEPS.length + 1 && !cancelled; i++) {
          const r = await api<{ application: ApplicationDto; kit?: KitDto; progress: KitProgressDto }>(auth, "/v1/apply-ai/kit", {
            body: { postingId, resumeId, step: true },
          });
          if (cancelled) return;
          setApp(r.application);
          setProgress(r.progress);
          if (r.kit) return setKit(r.kit);
        }
      } catch (e) {
        if (!cancelled) setError(e as ApiError);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [auth, postingId, resumeId, applicationId, nonce]);

  const [jobOpened, setJobOpened] = useState(0);
  const [androidWeb, setAndroidWeb] = useState(false);
  useEffect(() => setAndroidWeb(isAndroidBrowser()), []);
  /** Score again after a failed or stuck score: the server gives the scoring a fresh start. */
  async function rescore() {
    if (!app) return;
    const r = await api<{ application: ApplicationDto }>(auth, `/v1/applications/${app.id}/rescore`, { method: "POST", body: {} });
    setApp(r.application);
  }

  // Lost the connection while preparing: pick up again by itself once it's back (the kit is saved server-side).
  // Only for a dropped connection (no response at all), a few times, with a pause; server errors wait for "Try again".
  const autoRetries = useRef(0);
  useEffect(() => {
    if (error?.code !== "NETWORK" || error.status !== 0 || autoRetries.current >= 5) return;
    let live = true;
    void whenOnline(10 * 60_000).then((ok) => {
      if (!ok || !live) return;
      setTimeout(() => live && (autoRetries.current++, setNonce((n) => n + 1)), 3000);
    });
    return () => {
      live = false;
    };
  }, [error]);

  // The AI was busy (free-tier limits reset within a minute): try again by itself, a few times, with a visible countdown.
  const busyRetries = useRef(0);
  const [retryIn, setRetryIn] = useState<number | null>(null);
  useEffect(() => {
    if (!error || !["UPSTREAM_ERROR", "RATE_LIMITED"].includes(error.code) || busyRetries.current >= 3) return setRetryIn(null);
    let left = 30 + busyRetries.current * 15;
    setRetryIn(left);
    const t = setInterval(() => {
      left -= 1;
      setRetryIn(left);
      if (left <= 0) {
        clearInterval(t);
        busyRetries.current++;
        setRetryIn(null);
        setNonce((n) => n + 1);
      }
    }, 1000);
    return () => clearInterval(t);
  }, [error]);

  // Poll while Hirelens AI scores the tailored resume.
  useEffect(() => {
    if (!app?.rescoring) return;
    const t = setTimeout(() => api<{ application: ApplicationDto }>(auth, `/v1/applications/${app.id}`).then((r) => setApp(r.application)).catch(() => undefined), 2500);
    return () => clearTimeout(t);
  }, [app, auth]);

  if (!resumeId && !applicationId) {
    return (
      <Section title="Apply with AI">
        <p className="text-sm text-muted-foreground">Apply with AI tailors your resume to this job, so it needs your resume first.</p>
        <Button onClick={onNeedResume}>Attach your resume</Button>
      </Section>
    );
  }
  if (!kit || !app) {
    const current = progress.next ?? "fit";
    const doneCount = progress.done.length;
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-4 py-12 text-center" role="status" aria-live="polite">
        {error ? (
          <TriangleAlert className="size-8 text-amber-300" aria-hidden="true" />
        ) : (
          <Loader2 className="size-8 animate-spin text-zinc-300" aria-hidden="true" />
        )}
        <p className="text-lg font-medium">{error ? (retryIn !== null ? `The AI is busy. Trying again in ${retryIn}s…` : "Paused") : `${STEPS.find((s) => s.id === current)!.label}…`}</p>
        <ol className="space-y-1 text-sm text-muted-foreground" aria-label="Steps">
          {STEPS.map((s) => {
            const done = progress.done.includes(s.id);
            const now = s.id === current && !done;
            return (
              <li key={s.id} className={cn("flex items-center justify-center gap-2", done && "text-emerald-300", now && !error && "text-zinc-100")}>
                {done ? (
                  <Check className="size-3.5" aria-label="Done" />
                ) : now && error ? (
                  <TriangleAlert className="size-3.5 text-amber-300" aria-label="Stopped here" />
                ) : now ? (
                  <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <span className="size-3.5" />
                )}{" "}
                {s.label}
              </li>
            );
          })}
        </ol>
        {error?.code === "PAYMENT_REQUIRED" ? (
          <div className="w-full">
            <PlansCard
              billing={billing}
              reason="You've used your free application kits"
              onPaid={() => {
                reloadBilling();
                setNonce((n) => n + 1);
              }}
            />
          </div>
        ) : error ? (
          <div className="w-full space-y-3 text-left">
            <ErrorState error={error} onRetry={() => setNonce((n) => n + 1)} />
            {retryIn !== null && <p className="text-center text-xs text-muted-foreground">Free AI limits reset every minute. You can also press Retry now.</p>}
            {doneCount > 0 && <p className="text-center text-xs text-muted-foreground">Finished steps are saved. Trying again continues from where it stopped.</p>}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">Hirelens AI uses only what&apos;s in your resume. This takes about half a minute.</p>
        )}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <header className="space-y-1">
        <p className="flex items-center gap-2 text-sm text-emerald-300">
          <Check className="size-4" aria-hidden="true" /> Your application is ready
        </p>
        <h3 className="text-xl font-semibold">
          {app.role} · {app.company}
        </h3>
      </header>

      <div className="grid grid-cols-2 gap-2 text-center">
        <Stat label="Your resume" value={app.score} busy={app.rescoring} onRetry={rescore} />
        <Stat label="Hirelens AI resume" value={app.tailoredScore} busy={app.rescoring} onRetry={rescore} />
      </div>
      <div className="flex flex-col gap-2 sm:flex-row" role="group" aria-label="Your next steps">
        <Button size="lg" className="flex-1" onClick={() => downloadPdf(kit.resume, `${app.role} ${app.company}`, kit.style)}>
          <Download aria-hidden="true" /> Download new resume
        </Button>
        {app.jobUrl && androidWeb && (
          // Android browser: applying happens in the app (it opens there at this job; the download page if not installed).
          <Button size="lg" variant="outline" className="flex-1" asChild>
            <a href={appIntentUrl(`/?job=${postingId}&apply=ai`)}>
              Apply in the app <Smartphone aria-hidden="true" />
            </a>
          </Button>
        )}
        {app.jobUrl && !androidWeb && (
          <Button size="lg" variant="outline" className="flex-1" asChild>
            <a
              href={app.jobUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => {
                // In the Android app, Apply now runs the whole application in the app's own browser.
                if (nativeApplyBrowser()) e.preventDefault();
                else tellExtensionCurrent(app.id, `${app.role} · ${app.company}`);
                setJobOpened((n) => n + 1);
              }}
            >
              Apply now <ExternalLink aria-hidden="true" />
            </a>
          </Button>
        )}
        <Button size="lg" variant="ghost" className="flex-1" onClick={() => downloadCoverLetter(kit.coverNote, `${app.role} ${app.company}`, kit.style)}>
          <Download aria-hidden="true" /> Download cover letter
        </Button>
      </div>
      {app.tailoredReportId && (
        <button className="text-sm underline underline-offset-2" onClick={() => onOpenReport(app.tailoredReportId!)}>
          See how your Hirelens AI resume matches
        </button>
      )}

      {originalScoresHigher(app) && (
        <div className="flex gap-2 rounded-xl border border-sky-500/30 bg-sky-500/10 p-3 text-sm text-sky-100" role="note">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <p>
            Your own resume fits this job better ({app.score} vs {app.tailoredScore} for the Hirelens AI one). We suggest applying with your original resume.
            The Hirelens AI version is still below if you want it.
          </p>
        </div>
      )}

      {kit.warnings.length > 0 && (
        <div className="flex gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-100">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <ul className="space-y-1">
            {kit.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      <section aria-label="Your application kit" className="space-y-4">
        <Paper title="Your Hirelens AI resume" actions={
          <>
            <CopyBtn text={kit.resume} label="Copy" />
            <Button size="sm" variant="outline" onClick={() => downloadPdf(kit.resume, `${app.role} ${app.company}`, kit.style)}>
              <Download aria-hidden="true" /> PDF
            </Button>
          </>
        }>
          <ResumePaper resume={kit.resume} style={kit.style} title={`${app.role} ${app.company}`} />
        </Paper>
        {(kit.changes.length > 0 || kit.gaps.length > 0) && (
          <div className="grid gap-3 text-sm sm:grid-cols-2">
            {plainChanges(kit.changes).length > 0 && <List title="What changed" items={plainChanges(kit.changes)} />}
            {kit.gaps.length > 0 && <List title="Not in your resume (left out)" items={kit.gaps} />}
          </div>
        )}
        <Paper title="Cover note" actions={<CopyBtn text={kit.coverNote} label="Copy" />}>
          <div className="p-5 text-[15px] leading-relaxed whitespace-pre-wrap text-zinc-900 sm:p-7" style={{ fontFamily: kit.style?.font }}>
            {kit.coverNote}
          </div>
        </Paper>
        <ApplyDetailsCard details={details} onSaved={setDetails} />
        {kit.answers.length > 0 && (
          <Paper title={`Answers to likely questions (${kit.answers.length})`}>
            <ol className="divide-y divide-zinc-200 text-zinc-900">
              {withDetails(kit.answers, details ?? {}).map((a) => (
                <li key={a.question} className="space-y-1.5 p-4 sm:px-6">
                  <p className="text-sm font-semibold">{a.question}</p>
                  <p className="text-[15px] leading-relaxed text-zinc-700">{a.answer}</p>
                  <CopyBtn text={a.answer} label="Copy" tone="light" />
                </li>
              ))}
            </ol>
          </Paper>
        )}
      </section>

      <div id="apply-choices" className="scroll-mt-4">
        <ApplyChoices app={app} kit={kit} details={details ?? {}} device={device} jobOpened={jobOpened} onChange={setApp} onOpenTracker={onOpenTracker} />
      </div>
    </div>
  );
}

type AiId = "anthropic" | "openai";
/** Everything that differs between the two AI apps. The flow itself is the same for both. */
const AI: Record<AiId, { name: string; client: ConnectorClient; ask: string; links: (q: string) => { label: string; href: string; external: boolean }[]; plan: string }> = {
  openai: {
    name: "ChatGPT",
    client: "chatgpt",
    ask: CHATGPT_ASK,
    links: (q) => [{ label: "Open ChatGPT", href: `https://chatgpt.com/?q=${encodeURIComponent(q)}`, external: true }],
    plan: "Needs ChatGPT Plus or Pro on the web.",
  },
  anthropic: {
    name: "Claude",
    client: "claude",
    ask: CLAUDE_ASK,
    links: (q) => [
      { label: "Open Claude app", href: `claude://claude.ai/new?q=${encodeURIComponent(q)}`, external: false },
      { label: "Claude on the web", href: `https://claude.ai/new?q=${encodeURIComponent(q)}`, external: true },
    ],
    plan: "Works on Claude's free plan; form filling in your browser needs a paid plan.",
  },
};

function ApplyChoices({
  app,
  kit,
  details,
  device,
  jobOpened,
  onChange,
  onOpenTracker,
}: {
  app: ApplicationDto;
  kit: KitDto;
  details: ApplyDetails;
  device: DeviceKind;
  /** Counts "Apply now" presses at the top, so this section asks whether it went through. */
  jobOpened: number;
  onChange: (a: ApplicationDto) => void;
  onOpenTracker: () => void;
}) {
  const { auth } = useSession();
  const [connector, setConnector] = useState<ConnectorStatusDto | null>(null);
  const [setupFor, setSetupFor] = useState<AiId | null>(null);
  const [queuedFor, setQueuedFor] = useState<AiId | null>(app.queuedAt ? (app.provider === "openai" ? "openai" : "anthropic") : null);
  const [asked, setAsked] = useState<AiId | "self" | null>(queuedFor);
  useEffect(() => {
    if (!jobOpened) return;
    if (nativeApplyBrowser()) void applyInAppRef.current();
    else setAsked("self");
  }, [jobOpened]);
  const applyInAppRef = useRef<() => Promise<void>>(async () => undefined);
  const [live, setLive] = useState(false);
  const [copied, setCopied] = useState(false);
  const [inApp, setInApp] = useState<"idle" | "busy">("idle");
  const extension = useExtensionPresent();
  const [platform, setPlatform] = useState<Platform>(device === "computer" ? "computer" : "android");
  useEffect(() => setPlatform(detectPlatform()), []);
  const isLinked = (id: AiId) =>
    connector ? (id === "openai" ? Boolean(connector.clients?.chatgpt.connected) : (connector.clients?.claude.connected ?? connector.connected)) : false;
  const [busy, setBusy] = useState<AiId | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  useEffect(() => {
    api<ConnectorStatusDto>(auth, "/v1/connector").then(setConnector).catch(() => setConnector({ connected: false, createdAt: null, lastUsedAt: null }));
  }, [auth]);

  if (app.status !== "preparing") {
    return (
      <Section title="Applied">
        <p className="text-sm text-emerald-300">In your tracker as applied{app.provider ? ` (with ${AI[app.provider].name})` : ""}.</p>
        <Button variant="outline" onClick={onOpenTracker}>
          Open tracker
        </Button>
      </Section>
    );
  }

  // Connected AI app: queue the job; the app reads it through the Hirelens AI connector.
  async function queueFor(id: AiId) {
    setError(null);
    setBusy(id);
    try {
      const r = await api<{ application: ApplicationDto }>(auth, `/v1/applications/${app.id}/queue`, { body: { provider: id } });
      onChange(r.application);
      setAsked(id);
      setQueuedFor(id);
    } catch (e) {
      setError(e as ApiError);
    } finally {
      setBusy(null);
    }
  }
  // Without the connector: copy the job and resume, open the AI app to paste.
  async function copyFor(id: AiId) {
    const original = originalScoresHigher(app);
    const text = [
      original
        ? `Help me apply for this job with my original resume (I'll attach it). Use only facts from it. Don't invent anything.`
        : `Help me apply for this job using ONLY the facts in my tailored resume below. Don't invent anything.`,
      `Job: ${app.role} at ${app.company}`,
      `Apply link: ${app.jobUrl ?? ""}`,
      ...(original ? [] : ["", "My tailored resume:", kit.resume]),
      "",
      "My cover note:",
      kit.coverNote,
    ].join("\n");
    await copyText(text);
    window.open(id === "openai" ? "https://chatgpt.com/" : "https://claude.ai/new", "_blank", "noopener");
    setAsked(id);
  }
  async function markApplied(provider?: AiId) {
    setError(null);
    try {
      const r = await api<{ application: ApplicationDto } | undefined>(auth, `/v1/applications/${app.id}/applied`, { body: provider ? { provider } : {}, queue: true });
      // Offline: saved on this device and sent when the connection is back.
      onChange(r?.application ?? { ...app, status: "applied", appliedAt: new Date().toISOString(), queuedAt: null, provider: provider ?? app.provider });
    } catch (e) {
      setError(e as ApiError);
    }
  }

  const spin = <Loader2 className="size-4 animate-spin text-zinc-400" aria-label="Checking" />;
  const link = "text-xs text-zinc-400 transition-colors hover:text-zinc-100";
  const dl = "text-xs text-zinc-300 underline underline-offset-2 transition-colors hover:text-white";

  /** The same card, same steps, for ChatGPT and Claude; only the recommendation differs. */
  const aiChoice = (id: AiId, featured: boolean) => {
    const a = AI[id];
    const on = isLinked(id);
    const settingUp = setupFor === id || (connector !== null && !on);
    return (
      <Choice
        key={id}
        title={`Apply with ${a.name}`}
        icon={<AiLogo id={id} />}
        featured={featured}
        badge={featured ? (on ? "Recommended · Connected" : "Recommended") : on ? "Connected" : undefined}
        body={`${a.name} reads this job from Hirelens AI, helps you through the employer's form, and marks it applied here. It asks before every change. ${a.plan}`}
        action={
          !connector ? spin : on && setupFor !== id ? (
            <Button size="sm" variant={featured ? "default" : "outline"} onClick={() => void queueFor(id)} disabled={busy !== null} aria-busy={busy === id}>
              {busy === id ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Wand2 aria-hidden="true" />} Apply with {a.name}
            </Button>
          ) : null
        }
        links={
          !connector ? null : (
            <>
              {on && setupFor !== id && (
                <button className={link} onClick={() => setSetupFor(id)}>
                  Connector settings
                </button>
              )}
              <button className={link} onClick={() => void copyFor(id)}>
                Copy &amp; paste instead
              </button>
            </>
          )
        }
      >
        {id === "openai" && !on && (
          <div className="text-xs leading-5 text-zinc-500">
            If you&apos;re applying to a number of roles, ChatGPT Plus ({chatGptPlusPrice()}, billed by OpenAI) lets ChatGPT pick up your applications from Hirelens AI and walk through each form with you. If you already have Plus or Pro, you can connect it right away. You can cancel anytime.{" "}
            <PlusGuide />
          </div>
        )}
        {connector && on && setupFor !== id && queuedFor === id && (
          <div className="space-y-2 rounded-lg bg-white/[0.04] p-3 text-[13px] text-zinc-300">
            <p>
              Added to your {a.name} queue. Open {a.name}: the request is already typed in, just send it. If {a.name} doesn&apos;t use Hirelens AI, ask it to use the Hirelens AI connector.
            </p>
            <div className="flex flex-wrap gap-2">
              {a.links(a.ask).map((l, i) => (
                <Button key={l.label} size="sm" variant={i === 0 ? "default" : "outline"} asChild>
                  <a href={l.href} {...(l.external ? { target: "_blank", rel: "noopener" } : {})}>
                    {l.label} {l.external && <ExternalLink aria-hidden="true" />}
                  </a>
                </Button>
              ))}
            </div>
          </div>
        )}
        {connector && settingUp && (
          <ConnectorSetup client={a.client} connected={on} onDone={() => (setConnector((c) => linked(c, a.client)), setSetupFor(null))} />
        )}
      </Choice>
    );
  };
  const useOriginal = originalScoresHigher(app) && Boolean(app.resumeId);
  const openOriginal = () => app.resumeId && void openDocumentFile(auth, app.resumeId).catch((e: ApiError) => setError(e));
  const phone = device !== "computer";
  // Live Apply: the one way to apply on a phone, and the first one on a computer.
  const self = (
    <Choice
      key="self"
      title="Live Apply"
      body={
        useOriginal
          ? "We open the employer's form here, fill it in and attach your own resume (it fits this job better). You check it and press Submit."
          : "We open the employer's form here, fill it in and attach your Hirelens AI resume. You check it and press Submit."
      }
      action={
        app.jobUrl ? (
          <Button size="sm" onClick={() => setLive(true)}>
            <Sparkles aria-hidden="true" /> Live Apply <span className="rounded bg-black/20 px-1 text-[10px]">beta</span>
          </Button>
        ) : null
      }
      links={
        <>
          {useOriginal ? (
            <>
              <button className={dl} onClick={openOriginal}>Download your resume</button>
              <button className={dl} onClick={() => downloadPdf(kit.resume, `${app.role} ${app.company}`, kit.style)}>Download Hirelens AI resume</button>
            </>
          ) : (
            <button className={dl} onClick={() => downloadPdf(kit.resume, `${app.role} ${app.company}`, kit.style)}>Download resume PDF</button>
          )}
        </>
      }
    />
  );
  // Android app: the employer's form opens inside Hirelens AI, filled, with the resume attached; the user submits.
  async function applyInApp() {
    const browser = nativeApplyBrowser();
    if (!browser || !app.jobUrl) return setLive(true);
    setInApp("busy");
    setError(null);
    try {
      const file = await api<{ name: string; mimeType: string; base64: string }>(auth, `/v1/applications/${app.id}/resume-file`);
      const data = { ...JSON.parse(fillPayload(app, kit, details)), watch: true, resume: { name: file.name, mimeType: file.mimeType, base64: file.base64 } };
      const r = await browser.open({ url: applyFormUrl(app.jobUrl), title: app.company, fill: JSON.stringify(data), keepSignIns: keepJobSiteSignIns() });
      if (r.applied) await markApplied();
      else setAsked("self");
    } catch (e) {
      setError(e instanceof ApiError ? e : new ApiError("UPSTREAM_ERROR", "Couldn't open the application page.", 0));
    } finally {
      setInApp("idle");
    }
  }
  applyInAppRef.current = applyInApp;
  const appApply = (
    <Choice
      key="in-app"
      title="Apply with AI"
      featured
      body="We open the employer's form right here, fill it in and attach your resume. You check it, complete any step the site asks for, and submit."
      action={
        app.jobUrl ? (
          <Button size="sm" onClick={() => void applyInApp()} disabled={inApp === "busy"} aria-busy={inApp === "busy"}>
            {inApp === "busy" ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Sparkles aria-hidden="true" />} Open and fill the form
          </Button>
        ) : null
      }
      links={<button className={dl} onClick={() => downloadPdf(kit.resume, `${app.role} ${app.company}`, kit.style)}>Download resume PDF</button>}
    />
  );

  // iPhone: the employer's site opens in Safari; the Hirelens AI fill button (bookmarklet) fills it from the copied kit.
  const yourself = (
    <Choice
      key="yourself"
      title="Apply yourself"
      featured
      body="Press Apply now to open the employer's site in Safari. Copy your details here, then tap the “Fill with Hirelens AI” bookmark on the form. Attach the resume PDF from Files, check everything and submit."
      action={
        app.jobUrl ? (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => void copyText(fillPayload(app, kit, details)).then(() => setCopied(true))}>
              <ClipboardCopy aria-hidden="true" /> {copied ? "Details copied" : "Copy my details"}
            </Button>
          </div>
        ) : null
      }
      links={
        <>
          <button className={dl} onClick={() => downloadPdf(kit.resume, `${app.role} ${app.company}`, kit.style)}>Download resume PDF</button>
        </>
      }
    />
  );
  return (
    <Section title={phone ? "Apply" : "How do you want to apply?"}>
      {live && (
        <LiveApply
          applicationId={app.id}
          company={app.company}
          onClose={() => setLive(false)}
          onApplied={() => {
            setLive(false);
            void markApplied();
          }}
        />
      )}
      {platform === "computer" ? (
        <div className="space-y-2">
          <Choice
            key="extension"
            title="Hirelens AI extension (Chrome, Edge)"
            featured
            badge={extension ? "Installed · Recommended" : "Recommended"}
            body={
              extension
                ? "Press Apply now and go to its application form, even if the site asks you to sign in first. Then click the Hirelens AI button in the toolbar (or press Alt+Shift+H) and “Fill this page”. You check it and submit."
                : "Fills the employer's form in your own browser, with your resume attached, in one click. You check it and submit."
            }
            action={
              extension ? null : (
                <Button size="sm" asChild>
                  <a href="/extension/" target="_blank" rel="noopener noreferrer">
                    Get the extension
                  </a>
                </Button>
              )
            }
          />
          <p className="pt-2 text-[11px] leading-snug text-zinc-500">Or let your AI help: Claude and ChatGPT work best on their paid plans.</p>
          {aiChoice("anthropic", false)}
          {aiChoice("openai", false)}
          {self}
        </div>
      ) : platform === "ios" ? (
        <div className="space-y-2">
          {yourself}
          <p className="w-full rounded-full border border-white/10 bg-white/[0.03] px-4 py-2 text-center text-[11px] leading-snug text-zinc-400">
            For one-tap filling with your resume attached, use Hirelens AI on Android or on a computer with Chrome.
          </p>
        </div>
      ) : platform === "android-app" ? (
        <div className="space-y-2">{appApply}</div>
      ) : (
        <div className="space-y-2">
          {self}
          {platform === "android" && <GetAndroidApp />}
        </div>
      )}
      {(platform === "android" || platform === "ios") && <AppScenes showDownload={platform === "android"} />}
      {asked && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-background/40 p-3">
          <span className="text-sm">Did you apply?</span>
          <Button size="sm" onClick={() => void markApplied(asked === "self" ? undefined : asked)} disabled={busy !== null}>
            Yes, add to tracker
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setAsked(null)}>
            Not yet
          </Button>
        </div>
      )}
      {error && <ErrorState error={error} />}
    </Section>
  );
}

/** Small pop-up: why ChatGPT Plus helps, and how to get it, come back and connect. */
function PlusGuide() {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const click = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    // Escape closes just this pop-up, not the Apply with AI window around it.
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    };
    document.addEventListener("mousedown", click);
    document.addEventListener("keydown", key, true);
    return () => {
      document.removeEventListener("mousedown", click);
      document.removeEventListener("keydown", key, true);
    };
  }, [open]);
  return (
    <span ref={box} className="relative inline-block align-baseline">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="plus-guide"
        onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center gap-0.5 text-zinc-300 underline-offset-2 hover:underline"
      >
        How it works <ChevronRight className="size-3" aria-hidden="true" />
      </button>
      {open && (
        <span
          id="plus-guide"
          role="dialog"
          aria-label="Using Hirelens AI with ChatGPT"
          className="absolute top-full left-0 z-30 mt-2 block w-[min(20rem,80vw)] space-y-2 rounded-xl border border-white/10 bg-zinc-900 p-3 text-left text-xs leading-relaxed text-zinc-300 shadow-xl"
        >
          <span className="block font-medium text-zinc-100">Why connect ChatGPT</span>
          <span className="block">
            Hirelens AI writes your application. ChatGPT reads it from Hirelens AI, helps fill in the employer&apos;s form, and marks it applied here. You approve every step.
          </span>
          <span className="block font-medium text-zinc-100">How</span>
          <ol className="list-decimal space-y-1 pl-4">
            <li>
              Get ChatGPT Plus at{" "}
              <a className="underline" href="https://chatgpt.com/#pricing" target="_blank" rel="noopener noreferrer">
                chatgpt.com
              </a>{" "}
              ({chatGptPlusPrice()}, billed by OpenAI). If you already have Plus or Pro, you can skip this step.
            </li>
            <li>Come back here. Hirelens AI is free during early access.</li>
            <li>Choose “Connect ChatGPT” on this card (or in Account) and follow the steps.</li>
          </ol>
          <a className="inline-flex items-center gap-1 text-zinc-100 underline" href="/docs/#8-the-hirelens-connector-mcp" target="_blank" rel="noopener">
            Full guide in the docs <ExternalLink className="size-3" aria-hidden="true" />
          </a>
        </span>
      )}
    </span>
  );
}

/** Marks one AI app's link as connected in a status we already hold (after the user finishes setup). */
function linked(s: ConnectorStatusDto | null, client: ConnectorClient): ConnectorStatusDto {
  const now = { connected: true, createdAt: new Date().toISOString(), lastUsedAt: null };
  const off = { connected: false, createdAt: null, lastUsedAt: null };
  const base = s ?? { ...off };
  const clients = { claude: base.clients?.claude ?? { connected: base.connected, createdAt: base.createdAt, lastUsedAt: base.lastUsedAt }, chatgpt: base.clients?.chatgpt ?? off, [client]: now };
  return { ...clients.claude, clients };
}

const SETUP_STEPS: Record<ConnectorClient, React.ReactNode[]> = {
  claude: ["In Claude, open Settings → Connectors.", "Choose “Add custom connector”.", "Name it Hirelens AI, paste the link, then Add."],
  chatgpt: [
    "On ChatGPT on the web (Plus or Pro), turn on Developer mode in Settings if it isn't on.",
    "Open chatgpt.com/plugins, press +, then “Add custom MCP server”.",
    "Name it Hirelens AI, paste the link as Server URL, Authentication: No authentication.",
    "Confirm the warning, create it, then install it.",
  ],
};

/** One-time setup: a personal connector link the user adds to Claude or ChatGPT (one link per app). */
export function ConnectorSetup({ connected, onDone, client = "claude" }: { connected: boolean; onDone: (s: ConnectorStatusDto) => void; client?: ConnectorClient }) {
  const { auth } = useSession();
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  async function create() {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ url: string }>(auth, "/v1/connector", { body: { client } });
      setUrl(r.url);
    } catch (e) {
      setError(e as ApiError);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-2 text-[13px]">
      {!url ? (
        <>
          <p className="text-muted-foreground">
            {connected
              ? "Replacing the link stops the old one from working."
              : `One-time setup: connect ${client === "chatgpt" ? "ChatGPT" : "Claude"} to your Hirelens AI account.`}
          </p>
          <Button size="sm" onClick={() => void create()} disabled={busy} aria-busy={busy}>
            {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Link2 aria-hidden="true" />} {connected ? "Create a new connector link" : client === "chatgpt" ? "Connect ChatGPT" : "Connect Claude"}
          </Button>
        </>
      ) : (
        <>
          <p className="font-medium">Your private connector link (shown once):</p>
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded-md bg-white/5 px-2 py-1.5 text-xs">{url}</code>
            <CopyBtn text={url} label="Copy link" />
          </div>
          <ol className="list-decimal space-y-0.5 pl-5 text-muted-foreground">
            {SETUP_STEPS[client].map((step, i) => (
              <li key={i}>{step}</li>
            ))}
          </ol>
          <p className="text-xs text-muted-foreground">Keep the link private: anyone with it can read your queued applications.</p>
          <Button size="sm" onClick={() => onDone(linked(null, client))}>
            I&apos;ve added it
          </Button>
        </>
      )}
      {error && <ErrorState error={error} />}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h4 className="flex items-center gap-2 font-semibold">
        <Sparkles className="size-4" aria-hidden="true" /> {title}
      </h4>
      {children}
    </section>
  );
}

/** One way to apply, laid out like a settings row: name and note on the left, the action on the right. */
function Choice({
  title,
  icon,
  badge,
  featured = false,
  body,
  action,
  links,
  note,
  children,
}: {
  title: string;
  /** A small mark shown before the title (the AI app's own logo). */
  icon?: React.ReactNode;
  note?: string;
  badge?: string;
  /** The option we recommend: lifted card, accent hairline, brighter text. */
  featured?: boolean;
  body: string;
  action?: React.ReactNode;
  links?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "relative space-y-3 rounded-xl border px-4 py-3.5",
        featured
          ? "border-white/15 bg-gradient-to-b from-white/[0.07] to-white/[0.02] py-4 shadow-[0_8px_30px_-12px_rgba(99,102,241,0.45)]"
          : "border-white/[0.07] bg-white/[0.015]",
      )}
    >
      {featured && <span aria-hidden="true" className="absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-indigo-300/70 to-transparent" />}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
        <div className="min-w-0 space-y-1">
          <p className={cn("flex flex-wrap items-center gap-2 font-medium", featured ? "text-[15px] text-white" : "text-sm text-zinc-200")}>
            {icon}
            {title}
            {badge && (
              <span
                className={cn(
                  "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium",
                  featured ? "bg-indigo-400/15 text-indigo-200 ring-1 ring-indigo-300/25" : "bg-white/[0.08] text-zinc-300",
                )}
              >
                {featured && <span aria-hidden="true" className="size-1.5 rounded-full bg-indigo-300" />}
                {badge}
              </span>
            )}
          </p>
          <p className={cn("text-[13px] leading-5", featured ? "text-zinc-300" : "text-zinc-500")}>{body}</p>
          {links && <div className="flex flex-wrap gap-x-4 gap-y-1 pt-1">{links}</div>}
          {note && <p className="pt-1 text-[11px] leading-snug text-zinc-500">{note}</p>}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
      {children}
    </div>
  );
}

/** Android in a browser: the app does the whole application in one place. */
function GetAndroidApp() {
  const downloads = downloadsLabel(useApk().count);
  return (
    <Choice
      title="Get the Hirelens AI Android app"
      body="The app opens the employer's form inside Hirelens AI, fills it in and attaches your resume. You check it, clear any “I'm human” step and submit, all without leaving the app."
      action={
        <Button size="sm" variant="outline" asChild>
          <a href="/android/">
            <Download aria-hidden="true" /> Download for Android
            {downloads && <span className="text-xs font-normal text-muted-foreground">· {downloads}</span>}
          </a>
        </Button>
      }
    />
  );
}

/** A white "paper" card so the resume, note and answers stand out from the dark app. */
function Paper({ title, actions, children }: { title: string; actions?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-sm font-medium text-zinc-200">{title}</h4>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
      <div className="overflow-hidden rounded-lg bg-white shadow-[0_1px_0_rgba(255,255,255,.08),0_8px_30px_rgba(0,0,0,.35)]">{children}</div>
    </div>
  );
}

/** The tailored resume drawn exactly as it prints (the user's own resume layout), scaled to fit the screen. */
function ResumePaper({ resume, style, title }: { resume: string; style?: ResumeStyle | null; title: string }) {
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const pageW = style?.page === "Letter" ? 816 : 794; // CSS px at 96 dpi
  const [scale, setScale] = useState(1);
  const [height, setHeight] = useState(600);
  const html = resumeHtml(resume, title, style);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => setScale(Math.min(1, el.clientWidth / pageW));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [pageW]);
  const measure = () => {
    const doc = frame.current?.contentDocument;
    if (doc) setHeight(Math.max(320, doc.body.scrollHeight));
  };
  return (
    <div ref={box} className="w-full overflow-hidden" style={{ height: height * scale }}>
      <iframe
        ref={frame}
        title="Hirelens AI resume preview"
        srcDoc={html}
        onLoad={measure}
        sandbox="allow-same-origin"
        className="block origin-top-left border-0 bg-white"
        style={{ width: pageW, height, transform: `scale(${scale})` }}
      />
    </div>
  );
}

function List({ title, items }: { title: string; items: string[] }) {
  return (
    <div>
      <p className="mb-1 text-xs font-medium tracking-wide text-zinc-400 uppercase">{title}</p>
      <ul className="list-disc space-y-0.5 pl-5 text-zinc-300">
        {items.map((x) => (
          <li key={x}>{x}</li>
        ))}
      </ul>
    </div>
  );
}

function CopyBtn({ text, label, tone }: { text: string; label: string; tone?: "light" }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      size="sm"
      variant="outline"
      className={tone === "light" ? "h-7 border-zinc-300 bg-white px-2 text-xs text-zinc-700 hover:bg-zinc-100 hover:text-zinc-900" : undefined}
      onClick={() =>
        void copyText(text).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        })
      }
    >
      {done ? <Check aria-hidden="true" /> : <ClipboardCopy aria-hidden="true" />} {done ? "Copied" : label}
    </Button>
  );
}

/** A score card. Scoring is shown for up to 90 seconds; after that, or when scoring failed, it offers "Score again". */
function Stat({ label, value, busy, onRetry }: { label: string; value: number | null; busy?: boolean; onRetry?: () => Promise<void> }) {
  const [slow, setSlow] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [failed, setFailed] = useState(false);
  const waiting = value === null && busy && !slow;
  useEffect(() => {
    if (value !== null || !busy) return setSlow(false);
    const t = setTimeout(() => setSlow(true), 90_000);
    return () => clearTimeout(t);
  }, [value, busy]);
  async function retry() {
    if (!onRetry) return;
    setRetrying(true);
    setFailed(false);
    setSlow(false);
    try {
      await onRetry();
    } catch {
      setFailed(true);
    } finally {
      setRetrying(false);
    }
  }
  return (
    <div className="flex min-h-[92px] flex-col items-center justify-center rounded-xl border bg-background/40 p-3" aria-live="polite">
      {value !== null ? (
        <div className={cn("text-2xl font-bold", scoreTone(value))}>{value}</div>
      ) : waiting || retrying ? (
        <div className="flex h-8 items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Scoring…
        </div>
      ) : (
        <div className="space-y-1">
          <p className="text-xs text-muted-foreground">{failed ? "Couldn't reach Hirelens AI." : slow ? "Taking longer than usual." : "Couldn't score this one."}</p>
          {onRetry && (
            <button className="text-xs font-medium underline underline-offset-2" onClick={() => void retry()}>
              Score again
            </button>
          )}
        </div>
      )}
      <div className="mt-1 text-xs text-muted-foreground">{label}</div>
    </div>
  );
}

/** The cover letter as a printable page → "Save as PDF", in the resume's font. */
function downloadCoverLetter(text: string, name: string, style?: ResumeStyle | null) {
  const w = window.open("", "_blank");
  if (!w) return;
  const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const font = style?.font ? `${esc(style.font)}, ` : "";
  const body = text.split(/\n{2,}/).map((p) => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`).join("");
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(name)} – cover letter</title>
<style>@page{margin:22mm}body{font-family:${font}Georgia,serif;font-size:11.5pt;line-height:1.55;color:#111;max-width:170mm;margin:0 auto}p{margin:0 0 11pt}</style>
</head><body>${body}<script>window.onload=()=>setTimeout(()=>window.print(),200)</script></body></html>`);
  w.document.close();
}

/** Printable page → "Save as PDF" (works on phones too, through the share/print sheet). */
function downloadPdf(resume: string, name: string, style?: ResumeStyle | null) {
  const w = window.open("", "_blank");
  if (!w) return;
  const html = resumeHtml(resume, `${name} – resume`, style).replace("</body>", "<script>window.onload=()=>setTimeout(()=>window.print(),200)</script></body>");
  w.document.write(html);
  w.document.close();
}
