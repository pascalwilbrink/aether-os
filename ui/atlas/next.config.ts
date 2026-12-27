import path from "node:path";

import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // A self-contained server (.next/standalone) for the Docker image
  // (Dockerfile); tracing from the repository root takes the workspace
  // packages (design, sign-in) along.
  output: "standalone",
  outputFileTracingRoot: path.resolve(process.cwd(), "../.."),
  cacheComponents: true,
  experimental: {
    // Started on a cache from before files changed (a pull, a branch switch),
    // Turbopack (Next 16.4.6) announces a change after every render, and the
    // page refreshes without end. Costs a slower first compile in development.
    turbopackFileSystemCacheForDev: false,
    // A package imported on the catalog's Import page comes through its
    // Server Function as JSON (then on to Archeion): at most 10 MiB of
    // files, binary ones in base64.
    serverActions: { bodySizeLimit: "16mb" },
  },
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
