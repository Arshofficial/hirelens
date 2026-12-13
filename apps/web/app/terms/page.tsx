import type { Metadata } from "next";
import { PublicDoc } from "@/components/public-doc";

export const metadata: Metadata = { title: "Terms of use · HireLens" };

export default function Page() {
  return <PublicDoc id="terms" />;
}
