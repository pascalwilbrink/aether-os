# syntax=docker/dockerfile:1.7
# Loculus's image. Build from the repository root (the workspace and its
# lockfile are needed), then run it, its migrations first:
#
#   docker build -f loculus/Dockerfile -t aether-os/loculus .
#   docker run --rm --env-file loculus/.env aether-os/loculus migrate
#   docker run --env-file loculus/.env -p 3007:3007 aether-os/loculus
#
# Configuration comes from the environment, as in .env.example.
# Written by `faber image loculus` from loculus/faber.yaml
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
RUN pnpm install --frozen-lockfile --offline --filter "loculus..." \
  && pnpm --filter "loculus..." build \
  && pnpm --filter loculus deploy --legacy --prod /out \
  && cp -r loculus/dist /out/dist

FROM node:${NODE_VERSION}-bookworm-slim
ENV NODE_ENV=production PORT=3007
WORKDIR /app
COPY --from=build --chown=node:node /out ./
COPY --chmod=755 infra/docker/service-entrypoint.sh /usr/local/bin/service-entrypoint
USER node
EXPOSE 3007
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/health/live').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
ENTRYPOINT ["service-entrypoint"]
CMD ["start"]
