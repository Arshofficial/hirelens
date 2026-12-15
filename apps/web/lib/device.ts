/** "computer" (desktop/laptop) or "phone" (phones and tablets) — decides which Apply-with-AI steps to give. */
export type DeviceKind = "computer" | "phone";

export function detectDevice(): DeviceKind {
  if (typeof navigator === "undefined") return "computer";
  const ua = navigator.userAgent;
  if (/Android|iPhone|iPod|Mobile|Windows Phone/i.test(ua)) return "phone";
  const uaData = (navigator as Navigator & { userAgentData?: { mobile?: boolean } }).userAgentData;
  if (uaData && typeof uaData.mobile === "boolean") return uaData.mobile ? "phone" : "computer";
  // iPadOS reports itself as a Mac; touch points give it away.
  if (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) return "phone";
  return "computer";
}

/** Which apply flow fits: desktop browser, the Hirelens AI Android app, Android in a browser, or iPhone/iPad. */
export type Platform = "computer" | "android-app" | "android" | "ios";

export function detectPlatform(): Platform {
  if (typeof navigator === "undefined") return "computer";
  const ua = navigator.userAgent;
  if (/HireLensApp\//.test(ua)) return "android-app"; // the Android app adds this to its user agent
  if (/Android/i.test(ua)) return "android";
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return "ios";
  return detectDevice() === "phone" ? "android" : "computer";
}
