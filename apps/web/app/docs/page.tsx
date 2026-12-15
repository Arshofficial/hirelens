import type { Metadata } from "next";
import { PublicDoc } from "@/components/public-doc";

export const metadata: Metadata = { title: "How HireLens works · HireLens", description: "How HireLens finds jobs that fit your resume, scores your match, tailors your resume and cover note, and helps you apply.", alternates: { canonical: "/docs/" }, openGraph: { title: "How HireLens works · HireLens", description: "How HireLens finds jobs that fit your resume, scores your match, tailors your resume and cover note, and helps you apply.", url: "/docs/", images: ["/og.png"] } };

export default function Page() {
  return <PublicDoc id="how-it-works" />;
}
