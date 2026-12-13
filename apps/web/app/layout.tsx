import { ServiceWorker } from "@/components/sw-register";
import type { Metadata, Viewport } from "next";
import { SessionProvider } from "@/lib/session";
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
        <ServiceWorker />
        <SessionProvider>{children}</SessionProvider>
        <div className="hl-frame-glow" aria-hidden="true" />
        <div className="hl-frame" aria-hidden="true" />
      </body>
    </html>
  );
}
