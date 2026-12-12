"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/utils";
import { ApiStatus } from "./api-status";
import { Button } from "./ui/button";

const NAV = [
  { href: "/", label: "Chat" },
  { href: "/dashboard/", label: "Documents" },
  { href: "/chat/", label: "Chat" },
  { href: "/tracker/", label: "Tracker" },
  { href: "/admin/", label: "Metrics" },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { auth, email, setDemo, signOut } = useSession();
  return (
    <>
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <ApiStatus />
      {auth.demo && (
        <div className="bg-warning px-4 py-2 text-center text-sm text-warning-foreground">
          Demo mode — read-only, running on seeded <strong>Test</strong> data.{" "}
          <button
            className="underline underline-offset-2"
            onClick={() => {
              setDemo(false);
              router.push("/login/");
            }}
          >
            Sign in to use your own documents
          </button>
        </div>
      )}
      <header className="border-b">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-4 px-4 py-3">
          <Link href="/" className="font-semibold tracking-tight">
            HireLens
          </Link>
          <nav aria-label="Main" className="flex flex-wrap gap-1">
            {NAV.map((n) => (
              <Link
                key={n.href}
                href={n.href}
                aria-current={pathname === n.href ? "page" : undefined}
                className={cn("rounded-md px-3 py-1.5 text-sm hover:bg-accent", pathname === n.href && "bg-accent font-medium")}
              >
                {n.label}
              </Link>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2 text-sm text-muted-foreground">
            {email && <span className="hidden sm:inline">{email}</span>}
            {auth.token && (
              <Button variant="ghost" size="sm" onClick={() => signOut().then(() => router.push("/"))}>
                Sign out
              </Button>
            )}
          </div>
        </div>
      </header>
      <main id="main" className="mx-auto max-w-6xl px-4 py-6">
        {children}
      </main>
    </>
  );
}
