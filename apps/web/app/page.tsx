"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FileSearch, MessageSquareQuote, ShieldCheck, Gauge } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useSession } from "@/lib/session";

const FEATURES = [
  { icon: FileSearch, title: "Match report", body: "0–100 score, must-have vs nice-to-have coverage, missing keywords — every claim backed by a quote from your resume." },
  { icon: ShieldCheck, title: "Grounded tailoring", body: "Suggested bullets only from facts in your resume. Anything without a source is refused, not shown." },
  { icon: MessageSquareQuote, title: "Chat with citations", body: "Ask about your resume and job descriptions; answers stream in with inline sources." },
  { icon: Gauge, title: "Run like production", body: "Queue with retries, cache, rate limits, token budgets, cost tracking and CI evals — all visible on the metrics page." },
];

export default function Home() {
  const router = useRouter();
  const { auth, setDemo } = useSession();
  return (
    <main id="main" className="mx-auto max-w-5xl px-4 py-16">
      <p className="text-sm font-medium text-muted-foreground">HireLens</p>
      <h1 className="mt-2 max-w-3xl text-4xl font-bold tracking-tight sm:text-5xl">See exactly how your resume matches a job — with receipts.</h1>
      <p className="mt-4 max-w-2xl text-lg text-muted-foreground">
        Upload a resume and job descriptions. HireLens scores the fit, cites the evidence, and suggests resume bullets it can prove from your own words.
      </p>
      <div className="mt-8 flex flex-wrap gap-3">
        <Button
          size="lg"
          onClick={() => {
            setDemo(true);
            router.push("/dashboard/");
          }}
        >
          Try the demo (no sign-in)
        </Button>
        {auth.token ? (
          <Button size="lg" variant="outline" asChild>
            <Link href="/dashboard/">Open your workspace</Link>
          </Button>
        ) : (
          <Button size="lg" variant="outline" asChild>
            <Link href="/login/">Sign in</Link>
          </Button>
        )}
      </div>
      <section aria-labelledby="features" className="mt-16">
        <h2 id="features" className="sr-only">
          Features
        </h2>
        <div className="grid gap-4 sm:grid-cols-2">
          {FEATURES.map((f) => (
            <Card key={f.title}>
              <CardHeader className="flex-row items-center gap-3 space-y-0">
                <f.icon className="size-5" aria-hidden="true" />
                <CardTitle className="text-base">{f.title}</CardTitle>
              </CardHeader>
              <CardContent className="text-sm text-muted-foreground">{f.body}</CardContent>
            </Card>
          ))}
        </div>
      </section>
      <footer className="mt-16 text-sm text-muted-foreground">
        Built by Utkarsh Upadhyay ·{" "}
        <a className="underline underline-offset-2" href="https://github.com/Arshofficial/hirelens">
          Source on GitHub
        </a>
      </footer>
    </main>
  );
}
