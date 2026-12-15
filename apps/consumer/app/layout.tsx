import type { Metadata, Viewport } from "next";
import { ViewportRing } from "@hirelens/ui";
import "./globals.css";

const TITLE = "Hirelens AI — find jobs that fit your resume";
const DESCRIPTION =
  "Upload your resume once. Hirelens AI ranks live job postings by how well they fit, explains every score with quotes from your resume, and helps you apply with your own AI.";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "https://hirelens-consumer.onrender.com"),
  title: TITLE,
  description: DESCRIPTION,
  applicationName: "Hirelens AI",
  openGraph: { title: TITLE, description: DESCRIPTION, siteName: "Hirelens AI", type: "website", url: "/", images: [{ url: "/og.png", width: 1200, height: 630 }] },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION, images: ["/og.png"] },
  alternates: { canonical: "/" },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#050507" };

/** Runs before paint so the saved (or system) theme never flashes. Keep it tiny and dependency-free. */
const THEME_SCRIPT = `(function(){try{var t=localStorage.getItem('hirelens.theme');if(t!=='midnight'&&t!=='daylight'&&t!=='focus'){t=matchMedia('(prefers-color-scheme: light)').matches?'daylight':'midnight'}var d=document.documentElement;d.dataset.theme=t;d.dataset.tone=t==='daylight'?'light':'dark';d.dataset.motion=t==='focus'?'still':'live';if(/Android/i.test(navigator.userAgent)||(navigator.deviceMemory&&navigator.deviceMemory<=4))d.dataset.lite='1'}catch(e){}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="midnight" data-tone="dark" data-motion="live" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-screen antialiased">
        <a href="#main" className="skip-link">Skip to content</a>
        {children}
        <ViewportRing />
      </body>
    </html>
  );
}
