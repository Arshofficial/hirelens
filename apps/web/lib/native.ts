/** The Hirelens AI Android app's native apply browser (a Capacitor plugin), when running inside the app. */
type ApplyBrowser = { open(opts: { url: string; title: string; fill: string }): Promise<{ applied: boolean }> };

export function nativeApplyBrowser(): ApplyBrowser | null {
  if (typeof window === "undefined") return null;
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean; Plugins?: { ApplyBrowser?: ApplyBrowser } } }).Capacitor;
  return cap?.isNativePlatform?.() && cap.Plugins?.ApplyBrowser ? cap.Plugins.ApplyBrowser : null;
}
