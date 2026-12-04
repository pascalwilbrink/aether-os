# syntax=docker/dockerfile:1.7
# Iris's image (Next.js, `output: "standalone"` in next.config.ts). Build
# from the repository root (the workspace and its lockfile are needed):
#
#   docker build -f ui/iris/Dockerfile -t aether-os/iris .
#   docker run --env-file ui/iris/.env -p 3000:3000 aether-os/iris
#
# Configuration is read at request time (lib/config.ts), never baked into the
# build, so one image serves every environment.

ARG NODE_VERSION=22

FROM node:${NODE_VERSION}-bookworm-slim AS build
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true
# The store stays in this stage (pnpm fetch, then installs offline from it).
ENV npm_config_store_dir=/pnpm/store NEXT_TELEMETRY_DISABLED=1
RUN corepack enable
WORKDIR /repo
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
RUN pnpm fetch
COPY . .
RUN pnpm install --frozen-lockfile --offline --filter "iris..." \
  && pnpm --filter "iris..." build

FROM node:${NODE_VERSION}-bookworm-slim
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
WORKDIR /app
# The standalone server keeps the workspace's layout (ui/iris/server.js);
# its static files aren't part of it and are copied next to it (add
# public/ the same way once the app has one).
COPY --from=build --chown=node:node /repo/ui/iris/.next/standalone ./
COPY --from=build --chown=node:node /repo/ui/iris/.next/static ./ui/iris/.next/static
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/health/live').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "ui/iris/server.js"]
