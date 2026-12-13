import type { Metadata } from "next";
import { PublicDoc } from "@/components/public-doc";

export const metadata: Metadata = { title: "How HireLens works · HireLens" };

export default function Page() {
  return <PublicDoc id="how-it-works" />;
}
