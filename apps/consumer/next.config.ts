import type { NextConfig } from "next";

// Static export → a free Render static site, same as the user app.
const config: NextConfig = {
  output: "export",
  trailingSlash: true,
  images: { unoptimized: true },
  transpilePackages: ["@hirelens/ui"],
};

export default config;
