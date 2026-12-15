import type { Metadata } from "next";
import { PublicDoc } from "@/components/public-doc";

export const metadata: Metadata = { title: "Pricing and refunds · Hirelens AI", description: "3 free application kits, then a pass: 1 a month or 6 a year in $, € or £ (₹100 / ₹600). One-time payments, no auto-renew.", alternates: { canonical: "/pricing/" }, openGraph: { title: "Pricing and refunds · Hirelens AI", description: "3 free application kits, then a pass: 1 a month or 6 a year in $, € or £ (₹100 / ₹600). One-time payments, no auto-renew.", url: "/pricing/", images: ["/og.png"] } };

export default function Page() {
  return <PublicDoc id="pricing" />;
}
