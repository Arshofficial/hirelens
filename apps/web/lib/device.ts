/** "computer" (desktop/laptop) or "phone" (phones and tablets) — decides which Apply-with-AI steps to give. */
export type DeviceKind = "computer" | "phone";

export function detectDevice(): DeviceKind {
  if (typeof navigator === "undefined") return "computer";
  const uaData = (navigator as Navigator & { userAgentData?: { mobile?: boolean } }).userAgentData;
  if (uaData && typeof uaData.mobile === "boolean") return uaData.mobile ? "phone" : "computer";
  const ua = navigator.userAgent;
  if (/Android|iPhone|iPod|Mobile|Windows Phone/i.test(ua)) return "phone";
  // iPadOS reports itself as a Mac; touch points give it away.
  if (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) return "phone";
  return "computer";
}
