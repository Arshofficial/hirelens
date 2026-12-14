import type { Metadata } from "next";
import { FillSetup } from "@/components/pages/fill-setup";

export const metadata: Metadata = { title: "Fill with HireLens · HireLens" };

export default function Page() {
  return <FillSetup />;
}
