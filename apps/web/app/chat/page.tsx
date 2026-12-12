"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { LoadingState } from "@/components/states";

/** Chat moved to the home page; keep old links working. */
export default function ChatRedirect() {
  const router = useRouter();
  useEffect(() => router.replace("/"), [router]);
  return <LoadingState label="Opening chat…" rows={1} />;
}
