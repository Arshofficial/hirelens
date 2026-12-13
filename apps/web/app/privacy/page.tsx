import type { Metadata } from "next";
import { PublicDoc } from "@/components/public-doc";

export const metadata: Metadata = { title: "Privacy policy · HireLens" };

export default function Page() {
  return <PublicDoc id="privacy" />;
}
