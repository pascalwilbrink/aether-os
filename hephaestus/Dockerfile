# syntax=docker/dockerfile:1.7
# Hephaestus's image. Build from the repository root (the workspace and its
# lockfile are needed):
#
#   docker build -f hephaestus/Dockerfile -t aether-os/hephaestus .
#   docker run --rm --env-file hephaestus/.env aether-os/hephaestus migrate   # migrations, first
#   docker run --env-file hephaestus/.env -p 3002:3002 aether-os/hephaestus       # the service
#
# Configuration comes from the environment, as in .env.example.#
# Sandboxes (SANDBOX_DRIVER=docker) need a Docker engine: give it DOCKER_HOST,
# or mount the socket and run with its group. Repository checkouts go to the
# temporary directory, so keep /tmp writable with a read-only root filesystem.
# Every service's Dockerfile is the same apart from its name and port: keep
# them alike (faber image will write them, ../faber/CLAUDE.md).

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
# git: Hephaestus clones task repositories and moves commits in and out of
# the sandboxes as bundles (libs/runner).
RUN apt-get update \
  && apt-get install -y --no-install-recommends git ca-certificates \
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
