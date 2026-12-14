import { ServiceWorker } from "@/components/sw-register";
import type { Metadata, Viewport } from "next";
import { SessionProvider } from "@/lib/session";
import { SplashGate } from "@/components/splash";
import "./globals.css";

const TITLE = "HireLens — find jobs that fit your resume";
const DESCRIPTION =
  "Search thousands of live job postings, see how well each one fits your resume, and get tailored resume bullets before you apply. Free.";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "https://hirelens-web.onrender.com"),
  title: TITLE,
  description: DESCRIPTION,
  applicationName: "HireLens",
  openGraph: { title: TITLE, description: DESCRIPTION, siteName: "HireLens", type: "website", url: "/" },
  twitter: { card: "summary", title: TITLE, description: DESCRIPTION },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#000000" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">
        {/* Plain HTML so it paints before any script loads; SplashGate fades it out. */}
        <div id="hl-splash" role="status" aria-label="Loading HireLens">
          <div className="hl-splash-inner">
            <svg viewBox="0 0 64 40" width="96" height="60" aria-hidden="true">
              <defs>
                <clipPath id="hl-splash-clip"><circle cx="25" cy="20" r="14" /></clipPath>
                <linearGradient id="hl-splash-fit" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0" stopColor="#ffffff" />
                  <stop offset="1" stopColor="#a5b4fc" />
                </linearGradient>
              </defs>
              <circle className="hl-lens hl-lens-fit" cx="39" cy="20" r="14" fill="url(#hl-splash-fit)" clipPath="url(#hl-splash-clip)" />
              <circle className="hl-lens hl-lens-l" cx="25" cy="20" r="14" fill="none" stroke="rgba(255,255,255,0.6)" strokeWidth="2" />
              <circle className="hl-lens hl-lens-r" cx="39" cy="20" r="14" fill="none" stroke="#ffffff" strokeWidth="2" />
            </svg>
            <div className="hl-splash-word">HireLens</div>
            <div className="hl-splash-bar" />
            <p id="hl-splash-msg" aria-live="polite" />
          </div>
        </div>
        <noscript>
          <style>{"#hl-splash{display:none}"}</style>
        </noscript>
        <SplashGate />
        <ServiceWorker />
        <SessionProvider>{children}</SessionProvider>
        <div className="hl-frame-glow" aria-hidden="true" />
        <div className="hl-frame" aria-hidden="true" />
      </body>
    </html>
  );
}
