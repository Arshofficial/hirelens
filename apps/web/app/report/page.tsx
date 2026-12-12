"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { RequireSession } from "@/components/require-session";
import { LoadingState } from "@/components/states";
import { ReportView } from "@/components/views/report-view";

function Report() {
  return <ReportView id={useSearchParams().get("id")} />;
}

export default function ReportPage() {
  return (
    <AppShell>
      <RequireSession>
        <Suspense fallback={<LoadingState />}>
          <Report />
        </Suspense>
      </RequireSession>
    </AppShell>
  );
}
