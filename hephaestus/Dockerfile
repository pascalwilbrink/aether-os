# syntax=docker/dockerfile:1.7
# Hephaestus's image. Build from the repository root (the workspace and its
# lockfile are needed), then run it, its migrations first:
#
#   docker build -f hephaestus/Dockerfile -t aether-os/hephaestus .
#   docker run --rm --env-file hephaestus/.env aether-os/hephaestus migrate
#   docker run --env-file hephaestus/.env -p 3002:3002 aether-os/hephaestus
#
# Configuration comes from the environment, as in .env.example.
# Sandboxes (SANDBOX_DRIVER=docker) need a Docker engine: give it
# DOCKER_HOST, or mount the socket and run with its group. Repository
# checkouts go to the temporary directory, so keep /tmp writable with a
# read-only root filesystem.
# Production sandboxes: SANDBOX_DRIVER=docker-sandboxes (Docker Cloud
# Sandboxes' microVMs, no Docker engine needed) with
# DOCKER_SANDBOXES_USERNAME in config and DOCKER_SANDBOXES_ACCESS_TOKEN as a
# secret (a personal access token with sandbox:use), on a Docker account
# whose network policy denies by default (sbx --cloud policy init deny-all);
# SANDBOX_IMAGE and SANDBOX_IMAGES then name workload kits.
# Written by `faber image hephaestus` from hephaestus/faber.yaml
# (../faber/CLAUDE.md): don't edit it here. Change the descriptor's build,
# or the template every service shares (../faber/src/image.ts), then run it
# again; `faber check` fails while it's out of date.

ARG NODE_VERSION=22

FROM node:${NODE_VERSION}-bookworm-slim AS build
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true
# The store stays in this stage (pnpm fetch, then installs offline from it;
# the legacy deploy resolves again and needs the registry's metadata, which
# pnpm fetch doesn't keep).
ENV npm_config_store_dir=/pnpm/store
RUN corepack enable
WORKDIR /repo
# Dependencies first, from the lockfile alone, so they're cached across
# source changes.
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
RUN pnpm fetch
COPY . .
RUN pnpm install --frozen-lockfile --offline --filter "hephaestus..." \
  && pnpm --filter "hephaestus..." build \
  && pnpm --filter hephaestus deploy --legacy --prod /out \
  && cp -r hephaestus/dist /out/dist

FROM node:${NODE_VERSION}-bookworm-slim
# ca-certificates: git's HTTPS to the repositories' hosts.
# git: Hephaestus clones task repositories and moves commits in and out of
# the sandboxes as bundles (libs/runner).
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates git \
  && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production PORT=3002
WORKDIR /app
COPY --from=build --chown=node:node /out ./
COPY --chmod=755 infra/docker/service-entrypoint.sh /usr/local/bin/service-entrypoint
USER node
EXPOSE 3002
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/health/live').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
ENTRYPOINT ["service-entrypoint"]
CMD ["start"]
