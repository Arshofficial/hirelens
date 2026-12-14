import type { Metadata } from "next";
import { ExtensionSetup } from "@/components/pages/extension-setup";

export const metadata: Metadata = { title: "Browser extension · HireLens" };

export default function Page() {
  return <ExtensionSetup />;
}
