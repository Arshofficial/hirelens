import type { Metadata } from "next";
import { SessionProvider } from "@/lib/session";
import "./globals.css";

export const metadata: Metadata = {
  title: "HireLens — grounded resume ↔ job matching",
  description: "Job-match copilot: RAG match reports with citations, grounded resume tailoring, chat over your documents.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">
        <SessionProvider>{children}</SessionProvider>
        <div className="hl-frame-glow" aria-hidden="true" />
        <div className="hl-frame" aria-hidden="true" />
      </body>
    </html>
  );
}
