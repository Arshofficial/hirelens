import type { Metadata } from "next";
import { PublicDoc } from "@/components/public-doc";

export const metadata: Metadata = { title: "Privacy policy · Hirelens AI", description: "What Hirelens AI collects, why, who handles it, and how to delete everything.", alternates: { canonical: "/privacy/" }, openGraph: { title: "Privacy policy · Hirelens AI", description: "What Hirelens AI collects, why, who handles it, and how to delete everything.", url: "/privacy/", images: ["/og.png"] } };

export default function Page() {
  return <PublicDoc id="privacy" />;
}
