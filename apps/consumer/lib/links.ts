/**
 * Every link from the landing site into the user app, in one place. Point NEXT_PUBLIC_APP_URL at the
 * app (default: the live Render site); swap it when the own domain arrives.
 *
 * `/?open=<panel>` and `/?tab=jobs` need a small handler in apps/web that isn't built yet; until it is,
 * those links simply open the app's home screen.
 */
export const APP_URL = (process.env.NEXT_PUBLIC_APP_URL || "https://hirelens-web.onrender.com").replace(/\/$/, "");
export const API_URL = (process.env.NEXT_PUBLIC_API_URL || "https://hirelens-api-oop3.onrender.com").replace(/\/$/, "");

export type AppPanel = "tracker" | "account" | "referrals" | "documents" | "matches" | "metrics";

export const links = {
  signup: `${APP_URL}/login/?mode=signup`,
  signin: `${APP_URL}/login/?mode=signin`,
  referral: (code: string) => `${APP_URL}/login/?mode=signup&ref=${encodeURIComponent(code)}`,
  docs: `${APP_URL}/docs/`,
  privacy: `${APP_URL}/privacy/`,
  terms: `${APP_URL}/terms/`,
  llms: `${APP_URL}/llms.txt`,
  jobs: `${APP_URL}/?tab=jobs`,
  open: (panel: AppPanel) => `${APP_URL}/?open=${panel}`,
} as const;
