"use client";
import type { ApplicationDto, ApplyDetails, KitDto } from "@hirelens/shared";
import { api, type Auth } from "@/lib/api";
import { fillPayload } from "@/lib/fill-payload";
import { keepJobSiteSignIns, nativeApplyBrowser } from "@/lib/native";

type DirectApply = { url: string; title: string; company: string; text: string; resume: { name: string; mimeType: string; base64: string } | null };

/**
 * Apply now in the Android app: open the employer's form in the app's browser with the person's own resume attached and
 * their details filled in (no AI kit). Returns true when they said they submitted it (then it's in the tracker).
 */
export async function applyNowInApp(auth: Auth, postingId: string, resumeId: string, details: ApplyDetails): Promise<boolean> {
  const browser = nativeApplyBrowser();
  if (!browser) return false;
  const d = await api<DirectApply>(auth, `/v1/postings/${postingId}/direct-apply?resumeId=${resumeId}`);
  const app = { role: d.title, company: d.company } as ApplicationDto;
  const kit = { resume: d.text, coverNote: "", answers: [], changes: [], gaps: [], warnings: [], model: "" } as unknown as KitDto;
  const data = { ...JSON.parse(fillPayload(app, kit, details)), watch: true, ...(d.resume ? { resume: d.resume } : {}) };
  const r = await browser.open({ url: d.url, title: d.company, fill: JSON.stringify(data), keepSignIns: keepJobSiteSignIns() });
  if (r.applied) await api(auth, `/v1/postings/${postingId}/applied`, { method: "POST", body: {} });
  return r.applied;
}
