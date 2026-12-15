import type { AdminAlertDto } from "@hirelens/shared";
import type { Queryable } from "../db/index.js";

/** In-memory operational state, turned into warnings for admins on /v1/me. */
const state = {
  teraboxConfigured: false,
  teraboxOk: null as boolean | null, // null = not checked yet
  teraboxCheckedAt: 0,
  storeFailures: new Map<string, { at: number; err: string }>(),
  pauseAtDbMb: 0,
};

export function opsConfigure(o: { teraboxConfigured: boolean; pauseAtDbMb: number }) {
  state.teraboxConfigured = o.teraboxConfigured;
  state.pauseAtDbMb = o.pauseAtDbMb;
}
export function opsTerabox(ok: boolean) {
  state.teraboxOk = ok;
  state.teraboxCheckedAt = Date.now();
  if (ok) state.storeFailures.delete("tb");
}
export function opsStoreFailed(store: string, err: string) {
  state.storeFailures.set(store, { at: Date.now(), err: err.slice(0, 160) });
}

export async function adminAlerts(q: Queryable): Promise<AdminAlertDto[]> {
  const out: AdminAlertDto[] = [];
  const tbFail = state.storeFailures.get("tb");
  if (state.teraboxConfigured && (state.teraboxOk === false || (tbFail && Date.now() - tbFail.at < 3 * 3600_000))) {
    out.push({
      id: "terabox-session",
      level: "warning",
      title: "Terabox session expired",
      detail:
        "New job texts are going to Supabase Storage instead. Log in to the Hirelens AI Terabox account, copy fresh ndus, jsToken and bdstoken, and update TERABOX_NDUS, TERABOX_JSTOKEN and TERABOX_BDSTOKEN on Render (hirelens-api → Environment).",
    });
  }
  const sbFail = state.storeFailures.get("sb");
  if (sbFail && Date.now() - sbFail.at < 3 * 3600_000)
    out.push({ id: "storage-failing", level: "error", title: "Job text storage failing", detail: "Supabase Storage rejected job texts recently; postings keep their summary only until it recovers." });
  if (state.pauseAtDbMb > 0) {
    try {
      const [r] = await q.query<{ mb: number }>("select (pg_database_size(current_database()) / 1048576)::int as mb");
      const mb = Number(r?.mb ?? 0);
      if (mb >= state.pauseAtDbMb)
        out.push({ id: "db-full", level: "error", title: "Job refresh paused: database is full", detail: `The database is ${mb} MB (limit ${state.pauseAtDbMb} MB). New jobs are paused; nothing was deleted.` });
      else if (mb >= state.pauseAtDbMb * 0.8)
        out.push({ id: "db-near-full", level: "warning", title: "Database nearly full", detail: `The database is ${mb} MB of the ${state.pauseAtDbMb} MB safety limit.` });
    } catch {
      /* size unavailable */
    }
  }
  return out;
}
