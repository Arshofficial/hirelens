"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ExternalLink, FileUp, Github, Loader2, X } from "lucide-react";
import type { ExtraSource, ProfileExtraDto } from "@hirelens/shared";
import { Button } from "@/components/ui/button";
import { ApiError, api } from "@/lib/api";
import { useSession } from "@/lib/session";

type Repo = { name: string; html_url: string; description: string | null; language: string | null; stargazers_count: number; topics?: string[]; fork: boolean; pushed_at: string };

/**
 * Reads a GitHub user's PUBLIC profile and repositories straight from GitHub in the browser (no sign-in, nothing
 * private), as plain text for Hirelens AI to compare with the resume.
 */
async function readGithub(user: string): Promise<string> {
  const gh = (path: string, raw = false) =>
    fetch(`https://api.github.com${path}`, { headers: { Accept: raw ? "application/vnd.github.raw" : "application/vnd.github+json" } });
  const [pr, rr] = await Promise.all([gh(`/users/${encodeURIComponent(user)}`), gh(`/users/${encodeURIComponent(user)}/repos?per_page=100&sort=pushed&type=owner`)]);
  if (pr.status === 404) throw new Error("No GitHub user with that name.");
  if (pr.status === 403 || rr.status === 403) throw new Error("GitHub is limiting requests from this network. Try again in an hour.");
  if (!pr.ok || !rr.ok) throw new Error("Couldn't reach GitHub. Try again in a minute.");
  const profile = (await pr.json()) as { login: string; name: string | null; bio: string | null; blog: string | null; public_repos: number };
  const repos = ((await rr.json()) as Repo[])
    .filter((r) => !r.fork)
    .sort((a, b) => b.stargazers_count - a.stargazers_count || b.pushed_at.localeCompare(a.pushed_at))
    .slice(0, 12);
  if (!repos.length) throw new Error("That account has no public repositories of its own.");
  const readmes = await Promise.all(
    repos.slice(0, 8).map((r) =>
      gh(`/repos/${encodeURIComponent(profile.login)}/${encodeURIComponent(r.name)}/readme`, true)
        .then((x) => (x.ok ? x.text() : ""))
        .catch(() => ""),
    ),
  );
  const clean = (t: string) => t.replace(/<[^>]+>|!\[[^\]]*\]\([^)]*\)|\[!\[[^\]]*\]\([^)]*\)\]\([^)]*\)/g, " ").replace(/\s+/g, " ").trim();
  return [
    `GitHub user: ${profile.login}${profile.name ? ` (${profile.name})` : ""}`,
    profile.bio ? `Bio: ${profile.bio}` : "",
    profile.blog ? `Site: ${profile.blog}` : "",
    ...repos.flatMap((r, i) => [
      `Repository: ${r.name} (${r.html_url})`,
      `Description: ${r.description ?? ""}`,
      `Language: ${r.language ?? "-"} · Stars: ${r.stargazers_count}${r.topics?.length ? ` · Topics: ${r.topics.join(", ")}` : ""}`,
      readmes[i] ? `README: ${clean(readmes[i]!).slice(0, 700)}` : "",
    ]),
  ]
    .filter(Boolean)
    .join("\n")
    .slice(0, 24_000);
}

/** "Fill resume gaps": suggestions from the person's own GitHub and LinkedIn, kept only when they accept them. */
export function ProfileSources({ resumeGithub }: { resumeGithub?: string | null }) {
  const { auth } = useSession();
  const [extras, setExtras] = useState<ProfileExtraDto[] | null>(null);
  const [user, setUser] = useState("");
  const [busy, setBusy] = useState<ExtraSource | null>(null);
  const [error, setError] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api<{ extras: ProfileExtraDto[] }>(auth, "/v1/profile/extras")
      .then((r) => setExtras(r.extras))
      .catch(() => setExtras([]));
  }, [auth]);
  useEffect(() => {
    if (resumeGithub && !user) setUser(resumeGithub);
  }, [resumeGithub, user]);

  async function run(source: ExtraSource, work: () => Promise<{ extras: ProfileExtraDto[] }>) {
    setBusy(source);
    setError(null);
    try {
      setExtras((await work()).extras);
    } catch (e) {
      setError(e instanceof ApiError || e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setBusy(null);
    }
  }
  const fromGithub = () =>
    run("github", async () => {
      const name = user.trim().replace(/^@/, "").replace(/^https?:\/\/(www\.)?github\.com\//i, "").split("/")[0]!;
      if (!/^[a-z\d](?:[a-z\d-]{0,38})$/i.test(name)) throw new Error("Enter your GitHub username, like octocat.");
      const text = await readGithub(name);
      return api(auth, "/v1/profile/extras/suggest", { body: { source: "github", text } });
    });
  const fromLinkedin = (f: File) =>
    run("linkedin", () => {
      const form = new FormData();
      form.set("file", f);
      return api(auth, "/v1/profile/extras/linkedin", { form });
    });
  const setStatus = (id: string, status: "accepted" | "rejected") =>
    api<{ extras: ProfileExtraDto[] }>(auth, `/v1/profile/extras/${id}`, { method: "PATCH", body: { status } }).then((r) => setExtras(r.extras));
  const disconnect = (source: ExtraSource) =>
    api<{ extras: ProfileExtraDto[] }>(auth, `/v1/profile/extras?source=${source}`, { method: "DELETE" }).then((r) => setExtras(r.extras));

  const suggested = (extras ?? []).filter((e) => e.status === "suggested");
  const accepted = (extras ?? []).filter((e) => e.status === "accepted");
  const has = (s: ExtraSource) => (extras ?? []).some((e) => e.source === s);

  return (
    <section aria-label="Fill resume gaps" className="space-y-4 rounded-xl border bg-background/40 p-4">
      <div>
        <h4 className="font-medium">Fill resume gaps from GitHub and LinkedIn</h4>
        <p className="text-sm text-muted-foreground">
          Hirelens AI looks for projects, skills and roles your resume leaves out. Nothing is used unless you accept it; accepted items can go into your
          Hirelens AI resumes.
        </p>
      </div>

      <div className="space-y-2">
        <label htmlFor="gh-user" className="flex items-center gap-2 text-sm font-medium">
          <Github className="size-4" aria-hidden="true" /> GitHub (public repositories only)
        </label>
        <div className="flex flex-wrap gap-2">
          <input
            id="gh-user"
            value={user}
            onChange={(e) => setUser(e.target.value)}
            placeholder="Your GitHub username"
            autoComplete="off"
            className="min-w-0 flex-1 rounded-md border border-white/10 bg-white/5 px-3 py-1.5 text-sm outline-none focus:border-white/30"
          />
          <Button size="sm" onClick={() => void fromGithub()} disabled={busy !== null || !user.trim()} aria-busy={busy === "github"}>
            {busy === "github" ? <Loader2 className="animate-spin" aria-hidden="true" /> : null} Find gaps
          </Button>
          {has("github") && (
            <Button size="sm" variant="ghost" onClick={() => void disconnect("github")}>
              Disconnect
            </Button>
          )}
        </div>
      </div>

      <div className="space-y-2">
        <p className="flex items-center gap-2 text-sm font-medium">
          <FileUp className="size-4" aria-hidden="true" /> LinkedIn profile PDF
        </p>
        <p className="text-xs text-muted-foreground">On LinkedIn, open your profile → More (or Resources) → Save to PDF, then upload it here. Only its text is read; the file isn&apos;t kept.</p>
        <div className="flex flex-wrap gap-2">
          <input
            ref={file}
            type="file"
            accept="application/pdf"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void fromLinkedin(f);
              e.target.value = "";
            }}
          />
          <Button size="sm" variant="outline" onClick={() => file.current?.click()} disabled={busy !== null} aria-busy={busy === "linkedin"}>
            {busy === "linkedin" ? <Loader2 className="animate-spin" aria-hidden="true" /> : null} Upload LinkedIn PDF
          </Button>
          {has("linkedin") && (
            <Button size="sm" variant="ghost" onClick={() => void disconnect("linkedin")}>
              Remove LinkedIn items
            </Button>
          )}
        </div>
      </div>

      {error && (
        <p role="alert" className="text-sm text-red-300">
          {error}
        </p>
      )}

      {suggested.length > 0 && (
        <div className="space-y-2">
          <p className="text-sm font-medium">Missing from your resume ({suggested.length})</p>
          <ul className="space-y-2">
            {suggested.map((e) => (
              <li key={e.id} className="rounded-lg border border-white/10 bg-white/[0.03] p-3">
                <p className="text-[11px] tracking-wide text-muted-foreground uppercase">
                  {e.section} · from {e.source === "github" ? "GitHub" : "LinkedIn"}
                  {e.ref && (
                    <a href={e.ref} target="_blank" rel="noopener noreferrer" className="ml-1 inline-flex items-center gap-0.5 normal-case underline">
                      source <ExternalLink className="size-3" aria-hidden="true" />
                    </a>
                  )}
                </p>
                <p className="mt-1 text-sm">{e.text}</p>
                <div className="mt-2 flex gap-2">
                  <Button size="sm" onClick={() => void setStatus(e.id, "accepted")}>
                    <Check aria-hidden="true" /> Use it
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => void setStatus(e.id, "rejected")}>
                    <X aria-hidden="true" /> Not relevant
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {accepted.length > 0 && (
        <div className="space-y-2">
          <p className="text-sm font-medium">Used in your Hirelens AI resumes ({accepted.length})</p>
          <ul className="space-y-1.5">
            {accepted.map((e) => (
              <li key={e.id} className="flex items-start justify-between gap-2 text-sm">
                <span>
                  <span className="text-muted-foreground">{e.section}: </span>
                  {e.text}
                </span>
                <button className="shrink-0 text-xs text-muted-foreground underline" onClick={() => void setStatus(e.id, "rejected")}>
                  Remove
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {extras !== null && !suggested.length && !accepted.length && busy === null && !error && (
        <p className="text-xs text-muted-foreground">Nothing found yet. Add your GitHub username or LinkedIn PDF above.</p>
      )}
    </section>
  );
}
