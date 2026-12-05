# syntax=docker/dockerfile:1.7
# Themis's image. Build from the repository root (the workspace and its
# lockfile are needed), then run it, its migrations first:
#
#   docker build -f themis/Dockerfile -t aether-os/themis .
#   docker run --rm --env-file themis/.env aether-os/themis migrate
#   docker run --env-file themis/.env -p 3016:3016 aether-os/themis
#
# Configuration comes from the environment, as in .env.example.
# Written by `faber image themis` from themis/faber.yaml
# (../faber/CLAUDE.md): don't edit it here. Change the descriptor's build,
# or the template every service shares (../faber/src/image.ts), then run it
# again; `faber check` fails while it's out of date.

ARG NODE_VERSION=22
ARG OPA_VERSION=1.4.2

FROM openpolicyagent/opa:${OPA_VERSION}-static AS opa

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
# policies, beside dist/: Themis reads its base policies (policies/base)
# from there.
RUN pnpm install --frozen-lockfile --offline --filter "themis..." \
  && pnpm --filter "themis..." build \
  && pnpm --filter themis deploy --legacy --prod /out \
  && cp -r themis/dist /out/dist \
  && cp -r themis/policies /out/policies

FROM node:${NODE_VERSION}-bookworm-slim
ENV NODE_ENV=production PORT=3016
WORKDIR /app
COPY --from=build --chown=node:node /out ./
# opa: Themis checks policy versions and builds bundles with it, at the
# platform OPA's version.
COPY --from=opa /opa /usr/local/bin/opa
COPY --chmod=755 infra/docker/service-entrypoint.sh /usr/local/bin/service-entrypoint
USER node
EXPOSE 3016
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/health/live').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
ENTRYPOINT ["service-entrypoint"]
CMD ["start"]
