import type { Metadata } from "next";
import { PublicDoc } from "@/components/public-doc";

export const metadata: Metadata = { title: "Terms of use · Hirelens AI", description: "The terms for using Hirelens AI, run by Hirelens AI, India.", alternates: { canonical: "/terms/" }, openGraph: { title: "Terms of use · Hirelens AI", description: "The terms for using Hirelens AI, run by Hirelens AI, India.", url: "/terms/", images: ["/og.png"] } };

export default function Page() {
  return <PublicDoc id="terms" />;
}
