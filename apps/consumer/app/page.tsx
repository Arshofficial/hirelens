import { BrandMark, MoleculeBackdrop } from "@hirelens/ui";
import {
  ArrowRight,
  BadgeCheck,
  Briefcase,
  Check,
  FileText,
  Gauge,
  GraduationCap,
  KanbanSquare,
  MapPin,
  MessageSquare,
  Plus,
  Quote,
  Radio,
  ShieldCheck,
  Sparkles,
  Trash2,
  WifiOff,
} from "lucide-react";
import { Header } from "@/components/header";
import { HeroLens } from "@/components/hero-lens";
import { LiveCount } from "@/components/live-count";
import { Reveal } from "@/components/reveal";
import { Cta } from "@/components/cta";
import { ThemeSwitch } from "@/components/theme-switch";
import { Walkthrough } from "@/components/walkthrough";
import { AppScenes } from "@/components/app-scenes";
import { links } from "@/lib/links";

function SectionHead({ eyebrow, title, sub }: { eyebrow: string; title: React.ReactNode; sub?: string }) {
  return (
    <Reveal className="mx-auto mb-12 max-w-2xl text-center">
      <p className="eyebrow">{eyebrow}</p>
      <h2 className="mt-3 text-3xl font-semibold tracking-[-0.03em] text-balance sm:text-4xl">{title}</h2>
      {sub && <p className="mt-4 text-pretty text-muted-foreground">{sub}</p>}
    </Reveal>
  );
}

const STEPS = [
  { n: "01 / UPLOAD", icon: FileText, title: "Add your resume once.", body: "Hirelens AI reads it once and uses it everywhere: ranking, answers and reports." },
  { n: "02 / MATCH", icon: Gauge, title: "See fit scores, with reasons.", body: "Every job gets a score, and every claim quotes the line of your resume it came from." },
  { n: "03 / APPLY", icon: Sparkles, title: "Tailor and apply with AI.", body: "Get a tailored kit for the job, then finish it with ChatGPT or Claude, or on your own." },
];

const FEATURES = [
  { icon: Radio, title: "Live job pool", body: "Refreshed every couple of minutes from public job boards and company career pages." },
  { icon: Gauge, title: "Fit scoring", body: "Jobs ranked by the skills you have that each job asks for, plus meaning." },
  { icon: Quote, title: "Match reports", body: "Each requirement marked met, partial or missing, with proof quoted from your resume." },
  { icon: BadgeCheck, title: "Tailored bullets", body: "Your own experience in the job's language. Built only from facts in your resume." },
  { icon: MessageSquare, title: "Chat", body: "Ask about any posting, any skill or any Job ID, in plain words." },
  { icon: KanbanSquare, title: "Tracker", body: "Every job you analyse or apply to, with its score and status, in one place." },
  { icon: MapPin, title: "Location aware", body: "Flags roles you can't take from where you are, unless you say you'll relocate." },
  { icon: WifiOff, title: "Works offline", body: "Changes are kept on your device and sync when you're back online." },
];

const SOURCES = ["Adzuna", "Jooble", "Himalayas", "Remote OK", "Arbeitnow", "Remotive", "Jobicy", "Greenhouse boards", "Lever boards", "Ashby boards"];

const FAQ: [string, string][] = [
  ["Is Hirelens AI free to try?", "Yes. Searching, matching, match reports and chat are free. Your first 3 AI applications are free too."],
  ["Do I need ChatGPT or Claude?", "Only to finish an application with AI. Everything else happens inside Hirelens AI, and you can always download your tailored resume as a PDF and apply yourself."],
  ["Where do the jobs come from?", "Public job boards such as Adzuna, Jooble, Himalayas, Remote OK and Arbeitnow, plus company career boards on Greenhouse, Lever and Ashby. Every job shows its source. Postings older than 45 days are removed."],
  ["How is the fit score calculated?", "Hirelens AI compares the skills each job asks for with the skills in your resume, and also how close their meaning is, not just matching keywords. A match report then checks each requirement and quotes your resume as proof."],
  ["Is my resume shared anywhere?", "No. It's private to your account and used only to rank jobs, answer your questions and tailor your applications. Delete your account at any time and it goes with it."],
  ["Which countries are covered?", "Jobs come from many countries, including remote roles. Tell Hirelens AI where you work from and it flags jobs you can't take from there."],
  ["How does Invite & earn work?", "Share your HLR- code or link. When paid plans launch, you earn 10% of every payment made by people who joined with your code, and you can cash out from $20."],
];

export default function Home() {
  return (
    <div id="top" className="relative isolate overflow-x-clip">
      {/* Hard requirement 1: the app's wallpaper, fixed behind every section. */}
      <MoleculeBackdrop tone="auto" scrollTurn className="pointer-events-none fixed inset-0 -z-10 h-full w-full opacity-70 blur-[1px]" />
      <Header />

      <main id="main">
        {/* ---------- Hero ---------- */}
        <section className="relative flex min-h-[100svh] flex-col items-center justify-center px-5 pt-24 pb-16 text-center sm:px-8">
          <div className="grid-lines pointer-events-none absolute inset-0 -z-10" aria-hidden="true" />
          <div className="mb-8 text-foreground">
            <HeroLens />
          </div>
          <p className="eyebrow label-in">AI job-match copilot</p>
          <h1 className="label-in mt-5 max-w-4xl text-5xl font-semibold tracking-[-0.045em] text-balance sm:text-6xl lg:text-7xl" style={{ ["--d" as string]: "120ms" }}>
            Find jobs that fit <span className="font-serif font-normal italic tracking-[-0.02em]">you.</span>
          </h1>
          <p className="label-in mt-4 text-2xl tracking-[-0.02em] sm:text-3xl" style={{ ["--d" as string]: "220ms" }}>
            <span className="spectrum-text font-medium">Bring your career into focus.</span>
          </p>
          <p className="label-in mt-6 max-w-xl text-pretty text-muted-foreground" style={{ ["--d" as string]: "320ms" }}>
            Upload your resume once. See how well every live job fits, why, and what to change before you apply.
          </p>
          <div className="label-in mt-9 flex flex-wrap items-center justify-center gap-3" style={{ ["--d" as string]: "420ms" }}>
            <Cta href={links.signup}>
              Try now FREE <ArrowRight className="size-4" aria-hidden="true" />
            </Cta>
            <Cta href="#how" variant="ghost">
              See how it works
            </Cta>
          </div>
          <div className="mt-8 min-h-7">
            <LiveCount />
          </div>
        </section>

        {/* ---------- Problem → answer ---------- */}
        <section className="px-5 py-24 sm:px-8">
          <div className="mx-auto grid max-w-5xl gap-px overflow-hidden rounded-2xl border border-border bg-border sm:grid-cols-3">
            {["Hundreds of postings. Which ones fit?", "Generic resumes get skipped.", "Tracking applications gets messy."].map((t, n) => (
              <Reveal key={t} delay={n * 90} className="bg-background/80 p-7 backdrop-blur">
                <p className="font-mono text-[11px] text-muted-foreground">0{n + 1}</p>
                <p className="mt-3 text-lg font-medium tracking-tight">{t}</p>
              </Reveal>
            ))}
          </div>
          <Reveal className="mx-auto mt-10 max-w-2xl text-center">
            <p className="text-2xl font-semibold tracking-[-0.03em] sm:text-3xl">
              Hirelens AI reads both sides: <span className="font-serif font-normal italic">your resume and the job.</span>
            </p>
          </Reveal>
        </section>

        {/* ---------- How it works ---------- */}
        <section id="how" className="px-5 py-24 sm:px-8">
          <SectionHead eyebrow="How it works" title="Three steps. No guesswork." />
          <div className="mx-auto grid max-w-5xl gap-4 md:grid-cols-3">
            {STEPS.map(({ n, icon: Icon, title, body }, k) => (
              <Reveal key={n} delay={k * 110} className="group rounded-2xl border border-border bg-card/70 p-6 backdrop-blur transition-colors hover:bg-card">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[11px] tracking-widest text-muted-foreground">{n}</span>
                  <Icon className="size-5 text-muted-foreground transition-colors group-hover:text-ring" aria-hidden="true" />
                </div>
                <h3 className="mt-8 text-xl font-semibold tracking-tight">{title}</h3>
                <p className="mt-2 text-sm text-muted-foreground">{body}</p>
              </Reveal>
            ))}
          </div>
        </section>

        {/* ---------- Walkthrough ---------- */}
        <section id="walkthrough" className="px-5 py-24 sm:px-8">
          <SectionHead
            eyebrow="Walkthrough"
            title="A quick tour of the app."
            sub="Real screens from Hirelens AI. Follow the hands to see what to press, and the arrows for what to read."
          />
          <Reveal className="mx-auto max-w-6xl">
            <Walkthrough />
          </Reveal>
        </section>

        {/* ---------- Features ---------- */}
        <section id="features" className="px-5 py-24 sm:px-8">
          <SectionHead eyebrow="Features" title="Everything between you and the offer." />
          <div className="mx-auto grid max-w-6xl gap-px overflow-hidden rounded-2xl border border-border bg-border sm:grid-cols-2 lg:grid-cols-4">
            {FEATURES.map(({ icon: Icon, title, body }, k) => (
              <Reveal key={title} delay={(k % 4) * 70} className="group bg-background/85 p-6 backdrop-blur transition-colors hover:bg-card">
                <Icon className="size-5 text-muted-foreground transition-colors group-hover:text-ring" aria-hidden="true" />
                <h3 className="mt-5 font-medium tracking-tight">{title}</h3>
                <p className="mt-1.5 text-sm text-muted-foreground">{body}</p>
              </Reveal>
            ))}
          </div>
        </section>

        {/* ---------- Apply with AI ---------- */}
        <section id="apply" className="px-5 py-24 sm:px-8">
          <SectionHead eyebrow="Apply with AI" title="Your AI. Your application." sub="Hirelens AI builds the apply kit for the job. You finish it with the assistant you already use." />
          <div className="mx-auto grid max-w-4xl gap-4 sm:grid-cols-2">
            {[
              { name: "ChatGPT", logo: "/brands/openai-blossom-white.svg", tag: null, body: "Connect once, then apply from your ChatGPT chat with your Hirelens AI kit." },
              { name: "Claude", logo: "/brands/claude-spark.svg", tag: null, body: "Connect once, then apply from your Claude chat with your Hirelens AI kit." },
            ].map((a, k) => (
              <Reveal key={a.name} delay={k * 100} className="rounded-2xl border border-border bg-card/70 p-6 backdrop-blur">
                <div className="flex items-center gap-3">
                  {/* eslint-disable-next-line @next/next/no-img-element -- official mark from the owner's brand kit, unaltered */}
                  <img src={a.logo} width={20} height={20} alt="" aria-hidden="true" />
                  <h3 className="text-lg font-semibold tracking-tight">{a.name}</h3>
                  {a.tag && <span className="rounded-full border border-success/40 px-2 py-0.5 text-[11px] text-success">{a.tag}</span>}
                </div>
                <p className="mt-3 text-sm text-muted-foreground">{a.body}</p>
              </Reveal>
            ))}
          </div>
          <Reveal className="mx-auto mt-6 flex max-w-4xl flex-wrap items-center justify-center gap-x-6 gap-y-2 text-sm text-muted-foreground">
            <span className="inline-flex items-center gap-2"><FileText className="size-4" aria-hidden="true" /> Prefer manual? Download the PDF.</span>
            <a className="inline-flex items-center gap-2 hover:text-foreground" href="https://hirelens-web.onrender.com/extension/">
              Chrome extension <span className="rounded-full border border-success/40 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-success">Recommended</span>
            </a>
          </Reveal>
        </section>

        {/* ---------- Sources ---------- */}
        <section className="px-5 py-20 sm:px-8">
          <Reveal className="mx-auto max-w-5xl text-center">
            <p className="eyebrow">Where jobs come from</p>
            <ul className="mt-6 flex flex-wrap justify-center gap-2">
              {SOURCES.map((s) => (
                <li key={s} className="rounded-full border border-border bg-[var(--glass)] px-3 py-1.5 font-mono text-xs text-muted-foreground backdrop-blur">
                  {s}
                </li>
              ))}
            </ul>
            <p className="mt-5 text-sm text-muted-foreground">Every job shows its source. Postings older than 45 days are removed.</p>
          </Reveal>
        </section>

        {/* ---------- Who it's for ---------- */}
        <section className="px-5 py-24 sm:px-8">
          <SectionHead eyebrow="Who it's for" title="From first role to next move." />
          <div className="mx-auto grid max-w-5xl gap-4 md:grid-cols-3">
            {[
              { icon: GraduationCap, title: "Students & freshers", body: "Your first role, matched to what you've actually done.", soon: false },
              { icon: Briefcase, title: "Experienced", body: "Your next move, faster, with gaps spotted before you apply.", soon: false },
              { icon: Plus, title: "Businesses", body: "Post jobs on Hirelens AI and reach matched candidates.", soon: true },
            ].map(({ icon: Icon, title, body, soon }, k) => (
              <Reveal key={title} delay={k * 100} className="rounded-2xl border border-border bg-card/70 p-6 backdrop-blur">
                <div className="flex items-center justify-between">
                  <Icon className="size-5 text-muted-foreground" aria-hidden="true" />
                  {soon && <span className="rounded-full border border-border px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Coming soon</span>}
                </div>
                <h3 className="mt-6 text-lg font-semibold tracking-tight">{title}</h3>
                <p className="mt-1.5 text-sm text-muted-foreground">{body}</p>
              </Reveal>
            ))}
          </div>
        </section>

        {/* ---------- Pricing ---------- */}
        <section id="pricing" className="px-5 py-24 sm:px-8">
          <SectionHead eyebrow="Pricing" title="Less than a coffee." sub="Start free. No card needed." />
          <div className="mx-auto grid max-w-5xl gap-4 md:grid-cols-3">
            {[
              { name: "Free", price: "$0", per: "", note: "To get started", items: ["Search and chat", "Fit scores and match reports", "First 3 AI applications"], cta: { href: links.signup, label: "Start free" }, featured: false },
              { name: "Monthly", price: "$1", per: "/month", note: "When paid plans launch", items: ["Everything in Free", "AI applications after the first 3", "Billed monthly"], cta: null, featured: false },
              { name: "Yearly", price: "$6", per: "/year", note: "Launch price", items: ["Everything in Monthly", "The lowest price per month", "Billed once a year"], cta: null, featured: true },
            ].map((p, k) => (
              <Reveal key={p.name} delay={k * 100} className={p.featured ? "hl-rim rounded-2xl [--hl-r:16px]" : ""}>
                <div className="flex h-full flex-col rounded-2xl border border-border bg-card/80 p-6 backdrop-blur">
                  <div className="flex items-center justify-between">
                    <h3 className="font-medium">{p.name}</h3>
                    {p.featured && <span className="rounded-full bg-cta px-2 py-0.5 text-[11px] font-medium text-cta-foreground">Offer</span>}
                  </div>
                  <p className="mt-5">
                    <span className="text-4xl font-semibold tracking-[-0.04em]">{p.price}</span>
                    <span className="text-muted-foreground">{p.per}</span>
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">{p.note}</p>
                  <ul className="mt-6 flex-1 space-y-2.5 text-sm">
                    {p.items.map((it) => (
                      <li key={it} className="flex items-start gap-2">
                        <Check className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" /> {it}
                      </li>
                    ))}
                  </ul>
                  {p.cta ? (
                    <Cta href={p.cta.href} className="mt-7 w-full">{p.cta.label}</Cta>
                  ) : (
                    <span aria-disabled="true" className="mt-7 inline-flex h-11 w-full items-center justify-center rounded-full border border-dashed border-border text-sm text-muted-foreground">
                      Coming soon
                    </span>
                  )}
                </div>
              </Reveal>
            ))}
          </div>
          {/* One pass, wherever the job is posted. Stated about Hirelens AI only; no other service is named or compared. */}
          <Reveal>
            <div className="mx-auto mt-10 max-w-3xl rounded-2xl border border-border bg-card/60 p-6 text-left backdrop-blur">
              <h3 className="font-medium">One pass, wherever the job is posted</h3>
              <ul className="mt-4 grid gap-3 text-sm text-muted-foreground sm:grid-cols-3">
                <li>Company career pages, job boards and links people send you: open the job, and Hirelens AI prepares the application.</li>
                <li>Your resume, cover note and answers are made for each job, from your own resume, in one place.</li>
                <li>The Chrome extension and the Android app fill the employer&apos;s form on many applicant systems (Greenhouse, Lever, Ashby, SmartRecruiters and more). You check it and submit.</li>
              </ul>
              <p className="mt-4 text-xs text-muted-foreground">
                Some job sites offer their own AI tools for jobs on their site. A Hirelens AI pass isn&apos;t tied to one site.
              </p>
            </div>
          </Reveal>
        </section>

        {/* ---------- Invite & earn ---------- */}
        <section className="px-5 py-24 sm:px-8">
          <Reveal className="mx-auto max-w-5xl overflow-hidden rounded-2xl border border-border bg-card/70 backdrop-blur">
            <div className="grid gap-8 p-8 md:grid-cols-[1.3fr_1fr] md:items-center md:p-12">
              <div>
                <p className="eyebrow">Invite & earn</p>
                <h2 className="mt-3 text-3xl font-semibold tracking-[-0.03em]">Share Hirelens AI. Earn 10%.</h2>
                <p className="mt-3 text-muted-foreground">Of every paid order from people who join with your code, in real cash. Cash out from $20. Payouts start when paid plans launch.</p>
                <div className="mt-6 flex flex-wrap gap-3">
                  <Cta href={links.open("referrals")}>Get your code</Cta>
                </div>
              </div>
              <div className="rounded-xl border border-border bg-background/70 p-5 font-mono text-sm">
                <p className="text-xs text-muted-foreground">Your code looks like</p>
                <p className="mt-2 text-2xl tracking-wider">HLR-••••••</p>
                <p className="mt-4 text-xs text-muted-foreground">Friends enter it at sign-up, or open your link and it's filled in.</p>
              </div>
            </div>
          </Reveal>
        </section>

        {/* ---------- Trust ---------- */}
        <section className="px-5 py-24 sm:px-8">
          <SectionHead eyebrow="Trust & privacy" title="Your data, your control." />
          <div className="mx-auto grid max-w-5xl gap-4 md:grid-cols-3">
            {[
              { icon: ShieldCheck, title: "Private by default", body: "Your resume is used only for your matches, answers and applications." },
              { icon: Trash2, title: "Delete anytime", body: "Delete your account from Account settings and your data goes with it." },
              { icon: BadgeCheck, title: "Nothing made up", body: "Scores come with quotes from your resume; anything that can't be verified is removed." },
            ].map(({ icon: Icon, title, body }, k) => (
              <Reveal key={title} delay={k * 100} className="rounded-2xl border border-border bg-card/70 p-6 backdrop-blur">
                <Icon className="size-5 text-muted-foreground" aria-hidden="true" />
                <h3 className="mt-5 font-medium">{title}</h3>
                <p className="mt-1.5 text-sm text-muted-foreground">{body}</p>
              </Reveal>
            ))}
          </div>
          <Reveal className="mt-8 flex flex-wrap justify-center gap-x-6 gap-y-2 text-sm">
            <a className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline" href={links.privacy}>Privacy policy</a>
            <a className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline" href={links.terms}>Terms</a>
            <a className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline" href={links.docs}>How Hirelens AI works</a>
          </Reveal>
        </section>

        {/* ---------- FAQ ---------- */}
        <section id="faq" className="px-5 py-24 sm:px-8">
          <SectionHead eyebrow="FAQ" title="Questions, answered." />
          <div className="mx-auto max-w-3xl divide-y divide-border border-y border-border">
            {FAQ.map(([q, a]) => (
              <details key={q} className="group py-1">
                <summary className="flex cursor-pointer items-center justify-between gap-6 py-4 text-left font-medium">
                  {q}
                  <Plus className="faq-icon size-4 shrink-0 text-muted-foreground transition-transform duration-300" aria-hidden="true" />
                </summary>
                <p className="pb-5 text-sm text-pretty text-muted-foreground">{a}</p>
              </details>
            ))}
          </div>
        </section>

        {/* ---------- The Android app, illustrated ---------- */}
        <section id="android" className="px-5 py-24 text-center sm:px-8">
          <Reveal>
            <h2 className="text-3xl font-semibold tracking-[-0.03em] text-balance sm:text-4xl">
              Apply end to end, <span className="font-serif font-normal italic">in the app.</span>
            </h2>
            <p className="mx-auto mt-4 max-w-xl text-muted-foreground">
              The Android app opens the employer&apos;s form inside Hirelens AI, fills it in and attaches your resume. You check it and submit.
            </p>
            <div className="mt-10">
              <AppScenes />
            </div>
          </Reveal>
        </section>

        {/* ---------- Final CTA ---------- */}
        <section className="px-5 py-32 text-center sm:px-8">
          <Reveal>
            <BrandMark className="mx-auto size-12" />
            <h2 className="mt-8 text-4xl font-semibold tracking-[-0.04em] text-balance sm:text-5xl">
              Your next role is <span className="font-serif font-normal italic">in focus.</span>
            </h2>
            <div className="mt-9 flex justify-center">
              <Cta href={links.signup}>
                Try now FREE <ArrowRight className="size-4" aria-hidden="true" />
              </Cta>
            </div>
          </Reveal>
        </section>
      </main>

      {/* ---------- Footer ---------- */}
      <footer className="border-t border-border bg-background/80 px-5 py-14 backdrop-blur sm:px-8">
        <div className="mx-auto grid max-w-6xl gap-10 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1fr]">
          <div>
            <a href="#top" className="flex items-center gap-2.5 font-semibold tracking-tight">
              <BrandMark className="size-7" /> Hirelens AI
            </a>
            <p className="mt-3 max-w-xs text-sm text-muted-foreground">Find jobs that fit your resume.</p>
            <ThemeSwitch className="mt-5" />
          </div>
          <nav aria-label="Product">
            <p className="eyebrow">Product</p>
            <ul className="mt-4 space-y-2.5 text-sm text-muted-foreground">
              <li><a className="hover:text-foreground" href={links.jobs}>Jobs</a></li>
              <li><a className="hover:text-foreground" href={links.open("matches")}>My matches</a></li>
              <li><a className="hover:text-foreground" href={links.open("tracker")}>Tracker</a></li>
              <li><a className="hover:text-foreground" href={links.open("account")}>Account</a></li>
            </ul>
          </nav>
          <nav aria-label="Company">
            <p className="eyebrow">Learn</p>
            <ul className="mt-4 space-y-2.5 text-sm text-muted-foreground">
              <li><a className="hover:text-foreground" href={links.docs}>Docs</a></li>
              <li><a className="hover:text-foreground" href="#walkthrough">Walkthrough</a></li>
              <li><a className="hover:text-foreground" href="#faq">FAQ</a></li>
              <li><a className="hover:text-foreground" href={links.llms}>For AI assistants (llms.txt)</a></li>
            </ul>
          </nav>
          <nav aria-label="Legal">
            <p className="eyebrow">Legal</p>
            <ul className="mt-4 space-y-2.5 text-sm text-muted-foreground">
              <li><a className="hover:text-foreground" href={links.privacy}>Privacy</a></li>
              <li><a className="hover:text-foreground" href={links.terms}>Terms</a></li>
              <li><a className="hover:text-foreground" href={links.signin}>Sign in</a></li>
            </ul>
          </nav>
        </div>
        <p className="mx-auto mt-12 max-w-6xl text-xs text-muted-foreground">© 2026 Hirelens AI · ChatGPT is a trademark of OpenAI and Claude is a trademark of Anthropic; Hirelens AI is not affiliated with or endorsed by either.</p>
      </footer>
    </div>
  );
}
