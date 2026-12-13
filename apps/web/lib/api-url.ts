/**
 * API base URL. Set NEXT_PUBLIC_API_URL in production. In `next dev` it defaults to the same-origin
 * /hl-api proxy, so the app also works from other devices on the same Wi-Fi (http://<your-mac-ip>:3000).
 */
export const API_URL = (
  // In `next dev` always use the same-origin proxy: a URL like http://localhost:8787 baked in from an
  // older env would point other devices at themselves.
  process.env.NODE_ENV === "development"
    ? "/hl-api"
    : process.env.NEXT_PUBLIC_API_URL ||
      (typeof window !== "undefined" ? `${window.location.protocol}//${window.location.hostname}:8787` : "http://localhost:8787")
).replace(/\/$/, "");
