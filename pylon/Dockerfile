# syntax=docker/dockerfile:1.7
# Pylon's image. Build from the repository root (the workspace and its
# lockfile are needed):
#
#   docker build -f pylon/Dockerfile -t aether-os/pylon .
#   docker run --rm --env-file pylon/.env aether-os/pylon migrate   # migrations, first
#   docker run --env-file pylon/.env -p 3011:3011 aether-os/pylon       # the service
#
# Configuration comes from the environment, as in .env.example.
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
RUN pnpm install --frozen-lockfile --offline --filter "pylon..." \
  && pnpm --filter "pylon..." build \
  && pnpm --filter pylon deploy --legacy --prod /out \
  && cp -r pylon/dist /out/dist

FROM node:${NODE_VERSION}-bookworm-slim
ENV NODE_ENV=production PORT=3011
WORKDIR /app
COPY --from=build --chown=node:node /out ./
COPY --chmod=755 infra/docker/service-entrypoint.sh /usr/local/bin/service-entrypoint
USER node
EXPOSE 3011
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/health/live').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
ENTRYPOINT ["service-entrypoint"]
CMD ["start"]
