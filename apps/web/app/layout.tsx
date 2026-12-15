import { ServiceWorker } from "@/components/sw-register";
import type { Metadata, Viewport } from "next";
import { SessionProvider } from "@/lib/session";
import { SplashGate } from "@/components/splash";
import "./globals.css";

const TITLE = "Hirelens AI — find jobs that fit your resume";
const DESCRIPTION =
  "Search live job postings ranked by how well they fit your resume. Get a tailored resume, cover note and answers for each job, and fill the application with the Hirelens AI extension, Claude or ChatGPT. 3 free application kits.";
const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? "https://hirelens-web.onrender.com";

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: TITLE,
  description: DESCRIPTION,
  applicationName: "Hirelens AI",
  keywords: ["job search", "resume match", "tailored resume", "cover letter", "job application", "ATS resume", "remote jobs", "AI job application"],
  authors: [{ name: "Hirelens AI" }],
  alternates: { canonical: "/" },
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icon.svg", apple: "/apple-touch-icon.png" },
  openGraph: { title: TITLE, description: DESCRIPTION, siteName: "Hirelens AI", type: "website", url: "/", locale: "en_GB", images: [{ url: "/og.png", width: 1200, height: 630, alt: "Hirelens AI — find jobs that fit your resume" }] },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION, images: ["/og.png"] },
  robots: { index: true, follow: true },
};

/** Structured data for search engines: who runs Hirelens AI and what it costs (matches the Pricing page). */
const JSON_LD = {
  "@context": "https://schema.org",
  "@graph": [
    { "@type": "Organization", name: "Hirelens AI", url: SITE, logo: `${SITE}/icon-512.png`, email: "utkarsh4621@gmail.com" },
    {
      "@type": "WebApplication",
      name: "Hirelens AI",
      url: SITE,
      applicationCategory: "BusinessApplication",
      operatingSystem: "Web, Android, Chrome",
      description: DESCRIPTION,
      offers: [
        { "@type": "Offer", name: "Free", price: "0", priceCurrency: "INR", description: "3 application kits" },
        { "@type": "Offer", name: "1 month pass", price: "100", priceCurrency: "INR" },
        { "@type": "Offer", name: "1 year pass", price: "600", priceCurrency: "INR" },
      ],
    },
  ],
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#000000" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">
        {/* Before paint: phones on Android and the Android app get the light version of the glow (smooth WebViews). */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              "(function(){try{var u=navigator.userAgent,d=document.documentElement;if(/HireLensApp\\//.test(u))d.dataset.app='android';if(/Android/i.test(u)||(navigator.deviceMemory&&navigator.deviceMemory<=4))d.dataset.lite='1'}catch(e){}})();",
          }}
        />
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD) }} />
        {/* Plain HTML so it paints before any script loads; SplashGate fades it out. */}
        <div id="hl-splash" role="status" aria-label="Loading Hirelens AI">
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
            <div className="hl-splash-word">Hirelens AI</div>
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
