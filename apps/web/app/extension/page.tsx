import type { Metadata } from "next";
import { ExtensionSetup } from "@/components/pages/extension-setup";

export const metadata: Metadata = { title: "Browser extension · Hirelens AI", description: "The Hirelens AI extension for Chrome and Edge fills employer application forms with your details, cover note and resume. You check and submit.", alternates: { canonical: "/extension/" }, openGraph: { title: "Browser extension · Hirelens AI", description: "The Hirelens AI extension for Chrome and Edge fills employer application forms with your details, cover note and resume. You check and submit.", url: "/extension/", images: ["/og.png"] } };

export default function Page() {
  return <ExtensionSetup />;
}
