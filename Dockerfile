# syntax=docker/dockerfile:1.7
# Every Aether-os service in one image: the NestJS services, Iris and Atlas,
# started together by infra/docker/all-in-one/start.mjs (migrations first).
# For trying Aether-os out, demos and small installations; a real deployment
# runs each service's own image (<service>/Dockerfile) so they scale and fail
# apart. Echo (Python) isn't included.
#
#   docker build -t aether-os/all-in-one .
#   docker run --env-file aether.env -p 3000-3016:3000-3016 aether-os/all-in-one
#
# It needs the infrastructure from docker-compose.yml (Postgres with a database
# per service, RabbitMQ, OpenBao, OPA, ...). Configuration, in aether.env:
#   - shared variables go to every service (RABBITMQ_URL, PISTIS_ISSUER, ...);
#   - DATABASE_URL_TEMPLATE=postgres://aether:aether@postgres:5432/{service}
#     gives each service its own database;
#   - <SERVICE>__<NAME> sets <NAME> for one service only
#     (KAIROS__PISTIS_CLIENT_SECRET=..., IRIS__PISTIS_CLIENT_SECRET=...);
#   - <SERVICE>_URL (POLIS_URL, ...) defaults to the service in the container;
#   - AETHER_SERVICES=polis,pistis,iris runs only those, AETHER_MIGRATE=false
#     skips the migrations, AETHER_DRY_RUN=true prints the plan.

ARG NODE_VERSION=22
ARG OPA_VERSION=1.4.2

# Themis checks policy sets and builds OPA's bundle with opa (themis/Dockerfile).
FROM openpolicyagent/opa:${OPA_VERSION}-static AS opa

FROM node:${NODE_VERSION}-bookworm-slim AS build
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true NEXT_TELEMETRY_DISABLED=1
ENV npm_config_store_dir=/pnpm/store
RUN corepack enable
WORKDIR /repo
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
RUN pnpm fetch
COPY . .
# Everything, built; then Iris's and Atlas's standalone servers made whole
# (their static files), the build caches dropped, and the development
# dependencies removed (without scripts: the packages' `prepare` builds would
# run again without their build tools, and delete what was built).
RUN pnpm install --frozen-lockfile --offline \
  && pnpm build \
  && for app in iris atlas; do \
       cp -r ui/$app/.next/static ui/$app/.next/standalone/ui/$app/.next/static \
       && rm -rf ui/$app/.next/cache; \
     done \
  && pnpm install --frozen-lockfile --offline --prod --ignore-scripts

FROM node:${NODE_VERSION}-bookworm-slim
# git: Hephaestus clones task repositories (see hephaestus/Dockerfile).
RUN apt-get update \
  && apt-get install -y --no-install-recommends git ca-certificates \
  && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
WORKDIR /app
COPY --from=build --chown=node:node /repo ./
COPY --from=opa /opa /usr/local/bin/opa
COPY infra/docker/all-in-one/start.mjs /usr/local/lib/aether/start.mjs
USER node
# Iris 3000, the services 3001-3016 (Atlas 3012).
EXPOSE 3000-3016
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s \
  CMD node /usr/local/lib/aether/start.mjs --health
CMD ["node", "/usr/local/lib/aether/start.mjs"]
