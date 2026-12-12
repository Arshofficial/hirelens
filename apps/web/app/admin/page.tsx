"use client";

import { AppShell } from "@/components/app-shell";
import { RequireSession } from "@/components/require-session";
import { MetricsView } from "@/components/views/metrics-view";

export default function AdminPage() {
  return (
    <AppShell>
      <RequireSession>
        <MetricsView />
      </RequireSession>
    </AppShell>
  );
}
