"use client";

import { useEffect, useState } from "react";

/** Whether the Hirelens AI browser extension is installed in this browser (its content script answers a ping). */
export function useExtensionPresent(): boolean {
  const [present, setPresent] = useState(false);
  useEffect(() => {
    const on = (e: MessageEvent) => e.source === window && e.data?.type === "hirelens-extension-present" && setPresent(true);
    window.addEventListener("message", on);
    window.postMessage({ type: "hirelens-extension-ping" }, location.origin);
    return () => window.removeEventListener("message", on);
  }, []);
  return present;
}

/** Hand this browser's extension key to the extension; resolves when it confirms. */
export function sendTokenToExtension(token: string, timeoutMs = 4000): Promise<boolean> {
  return new Promise((resolve) => {
    const t = setTimeout(() => (window.removeEventListener("message", on), resolve(false)), timeoutMs);
    const on = (e: MessageEvent) => {
      if (e.source !== window || e.data?.type !== "hirelens-extension-connected") return;
      clearTimeout(t);
      window.removeEventListener("message", on);
      resolve(true);
    };
    window.addEventListener("message", on);
    window.postMessage({ type: "hirelens-extension-connect", token }, location.origin);
  });
}

/** Tell the extension which job the user is about to open, so it picks it on the employer's form. */
export function tellExtensionCurrent(applicationId: string, label: string) {
  window.postMessage({ type: "hirelens-extension-current", applicationId, label }, location.origin);
}
