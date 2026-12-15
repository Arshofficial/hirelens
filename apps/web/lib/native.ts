/** The Hirelens AI Android app's native apply browser (a Capacitor plugin), when running inside the app. */
type ApplyBrowser = {
  open(opts: { url: string; title: string; fill: string; keepSignIns?: boolean }): Promise<{ applied: boolean }>;
  /** Newer app versions: open a page in the phone's browser (Google sign-in). */
  openExternal?(opts: { url: string }): Promise<void>;
  /** Newer app versions: sign out of every job site used in the app. */
  clearSignIns?(): Promise<void>;
};

const KEEP_KEY = "hirelens.keepJobSiteSignIns";
/** The person's choice: stay signed in to job sites inside the app (their sign-ins stay on this phone only). */
export function keepJobSiteSignIns(): boolean {
  try {
    return window.localStorage.getItem(KEEP_KEY) === "1";
  } catch {
    return false;
  }
}
export function setKeepJobSiteSignIns(on: boolean) {
  try {
    window.localStorage.setItem(KEEP_KEY, on ? "1" : "0");
  } catch {
    /* storage unavailable: the choice lasts this visit */
  }
}

export function nativeApplyBrowser(): ApplyBrowser | null {
  if (typeof window === "undefined") return null;
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean; Plugins?: { ApplyBrowser?: ApplyBrowser } } }).Capacitor;
  return cap?.isNativePlatform?.() && cap.Plugins?.ApplyBrowser ? cap.Plugins.ApplyBrowser : null;
}

const APP_PACKAGE = "com.hirelens.app";

/** In an Android browser (not the app): true. Used to send people to the app for applying. */
export function isAndroidBrowser(): boolean {
  if (typeof navigator === "undefined") return false;
  return /Android/i.test(navigator.userAgent) && !/HireLensApp\//.test(navigator.userAgent);
}

/**
 * A link that opens this Hirelens AI page in the Android app when it's installed, and the download page when it isn't
 * (Android "intent:" link with a browser fallback).
 */
export function appIntentUrl(pathAndQuery: string): string {
  const host = typeof location !== "undefined" ? location.host : "hirelens-web.onrender.com";
  const fallback = typeof location !== "undefined" ? `${location.origin}/android/` : "https://hirelens-web.onrender.com/android/";
  const path = pathAndQuery.startsWith("/") ? pathAndQuery : `/${pathAndQuery}`;
  return `intent://${host}${path}#Intent;scheme=https;package=${APP_PACKAGE};S.browser_fallback_url=${encodeURIComponent(fallback)};end`;
}
