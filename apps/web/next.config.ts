import type { NextConfig } from "next";

// Static export → deploys as a free Render static site (no cold starts for the UI itself).
const config: NextConfig = {
  output: "export",
  trailingSlash: true,
  images: { unoptimized: true },
  transpilePackages: ["@hirelens/shared"],
};

export default config;
