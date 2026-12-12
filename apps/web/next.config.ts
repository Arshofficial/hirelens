import { networkInterfaces } from "node:os";
import type { NextConfig } from "next";

// Dev only: let phones/laptops on the same Wi-Fi load the dev server (Next blocks unknown origins).
const lanHosts = Object.values(networkInterfaces())
  .flat()
  .filter((i) => i && i.family === "IPv4" && !i.internal)
  .map((i) => i!.address);

const dev = process.env.NODE_ENV !== "production";

// Static export → deploys as a free Render static site (no cold starts for the UI itself).
// In dev, the API is proxied through this server at /hl-api, so the browser only ever talks to
// port 3000 (no cross-port requests for Chrome to block when opened from another device).
const config: NextConfig = {
  ...(dev
    ? {
        skipTrailingSlashRedirect: true,
        rewrites: async () => [
          { source: "/hl-api/:path*", destination: `${process.env.API_PROXY_TARGET ?? "http://127.0.0.1:8787"}/:path*` },
        ],
      }
    : { output: "export" as const }),
  trailingSlash: true,
  images: { unoptimized: true },
  transpilePackages: ["@hirelens/shared"],
  allowedDevOrigins: lanHosts,
};

export default config;
