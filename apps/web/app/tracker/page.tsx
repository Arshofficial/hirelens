"use client";

import { AppShell } from "@/components/app-shell";
import { RequireSession } from "@/components/require-session";
import { TrackerView } from "@/components/views/tracker-view";

export default function TrackerPage() {
  return (
    <AppShell>
      <RequireSession>
        <TrackerView />
      </RequireSession>
    </AppShell>
  );
}
