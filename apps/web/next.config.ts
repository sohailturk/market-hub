import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // M13/M14: standalone output for the hardened infra/Dockerfile.web.
  output: "standalone",
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
