import path from "node:path";

import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // A self-contained server (.next/standalone) for the Docker image
  // (Dockerfile); tracing from the repository root takes the workspace
  // packages (harmonia, sign-in) along.
  output: "standalone",
  outputFileTracingRoot: path.resolve(process.cwd(), "../.."),
  /* config options here */
  cacheComponents: true,
  experimental: {
    // Started on a cache from before files changed (a pull, a branch switch),
    // Turbopack (Next 16.4.6) announces a change after every render, and the
    // page refreshes without end. Costs a slower first compile in development.
    turbopackFileSystemCacheForDev: false,
    // A new task's input files come through its Server Function (then on to
    // Loculus): up to 20 files of 25 MB each in principle; a request this large
    // covers the usual few.
    serverActions: { bodySizeLimit: "100mb" },
  },
  partialPrefetching: true,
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
