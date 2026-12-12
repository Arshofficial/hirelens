"use client";

import { AppShell } from "@/components/app-shell";
import { RequireSession } from "@/components/require-session";
import { DocumentsView } from "@/components/views/documents-view";

export default function DashboardPage() {
  return (
    <AppShell>
      <RequireSession>
        <DocumentsView />
      </RequireSession>
    </AppShell>
  );
}
