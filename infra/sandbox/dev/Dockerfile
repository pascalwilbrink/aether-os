# A sandbox image for agents that work on Aether-os itself (or any pnpm
# monorepo on Node 22): git, pnpm and what native modules build with.
# Hephaestus runs it like any sandbox image (hephaestus/CLAUDE.md,
# Sandboxes): as SANDBOX_USER, read-only root, /workspace a tmpfs, and the
# network only through its proxy (`runtime.networkAccess: restricted`, the
# npm registry is allowed by default). Agent versions choose it with
# `runtime.sandboxImage` once it's in Hephaestus's SANDBOX_IMAGES.
#
#   docker build -t aether-os/sandbox-dev infra/sandbox/dev
FROM node:22-bookworm-slim

ARG PNPM_VERSION=10.34.9

RUN apt-get update \
  && apt-get install -y --no-install-recommends \
    ca-certificates git openssh-client python3 make g++ jq \
  && rm -rf /var/lib/apt/lists/* \
  # pnpm installed, not through corepack: the root filesystem is read-only,
  # so nothing can be downloaded on first use.
  && npm install -g "pnpm@${PNPM_VERSION}" \
  && npm cache clean --force

# HOME is /workspace in a sandbox; keep pnpm's store and caches there too
# (the only writable place besides /tmp, which is noexec).
ENV PNPM_HOME=/workspace/.pnpm \
  npm_config_store_dir=/workspace/.pnpm-store \
  npm_config_cache=/workspace/.npm \
  CI=true

USER 1000:1000
WORKDIR /workspace
