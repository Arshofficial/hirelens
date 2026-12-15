/** The Hirelens AI Android app's native apply browser (a Capacitor plugin), when running inside the app. */
type ApplyBrowser = { open(opts: { url: string; title: string; fill: string }): Promise<{ applied: boolean }> };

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
