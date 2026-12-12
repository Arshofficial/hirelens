import { networkInterfaces } from "node:os";
import type { NextConfig } from "next";

// Dev only: let phones/laptops on the same Wi-Fi load the dev server (Next blocks unknown origins).
const lanHosts = Object.values(networkInterfaces())
  .flat()
  .filter((i) => i && i.family === "IPv4" && !i.internal)
  .map((i) => i!.address);

// Static export → deploys as a free Render static site (no cold starts for the UI itself).
const config: NextConfig = {
  output: "export",
  trailingSlash: true,
  images: { unoptimized: true },
  transpilePackages: ["@hirelens/shared"],
  allowedDevOrigins: lanHosts,
};

export default config;
