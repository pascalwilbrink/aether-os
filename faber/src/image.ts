import type { Descriptor } from './descriptor.js';

/** A service's image recipe, next to its `package.json`. */
export const DOCKERFILE = 'Dockerfile';

/** Where comments wrap, as the hand-written Dockerfiles did. */
const WIDTH = 76;

/**
 * A NestJS service's `Dockerfile` (CLAUDE.md, Images), from one template:
 * install and build the service and what it depends on from the lockfile,
 * `pnpm deploy` it with its `dist/`, then a slim Node image running as
 * `node` through the shared entrypoint (`start`, or `migrate`). The
 * descriptor's `build` adds packages, directories and tools, each with its
 * reason as a comment. Deterministic: the same descriptor, the same bytes.
 */
export function renderDockerfile(descriptor: Descriptor): string {
  const { service, port, image } = descriptor;
  const title = service.charAt(0).toUpperCase() + service.slice(1);
  const build = descriptor.build;
  const packages = sorted(build?.packages ?? {});
  const files = sorted(build?.files ?? {});
  const tools = sorted(build?.tools ?? {});

  const run = [
    `docker build -f ${service}/Dockerfile -t ${image} .`,
    ...(descriptor.database
      ? [`docker run --rm --env-file ${service}/.env ${image} migrate`]
      : []),
    `docker run --env-file ${service}/.env -p ${port}:${port} ${image}`,
  ];
  const lines: string[] = [
    '# syntax=docker/dockerfile:1.7',
    ...comment(
      `${title}'s image. Build from the repository root (the workspace and its lockfile are needed), then run it${descriptor.database ? ', its migrations first' : ''}:`,
    ),
    '#',
    ...run.map((command) => `#   ${command}`),
    '#',
    ...comment('Configuration comes from the environment, as in .env.example.'),
    ...(build?.notes ?? []).flatMap(comment),
    ...comment(
      `Written by \`faber image ${service}\` from ${service}/faber.yaml (../faber/CLAUDE.md): don't edit it here. Change the descriptor's build, or the template every service shares (../faber/src/image.ts), then run it again; \`faber check\` fails while it's out of date.`,
    ),
    '',
    'ARG NODE_VERSION=22',
    ...tools.map(([name, tool]) => `ARG ${argument(name)}=${tool.version}`),
    '',
  ];

  for (const [name, tool] of tools) {
    const variant = tool.variant ? `-${tool.variant}` : '';
    lines.push(
      `FROM ${tool.image}:\${${argument(name)}}${variant} AS ${name}`,
      '',
    );
  }

  lines.push(
    'FROM node:${NODE_VERSION}-bookworm-slim AS build',
    'ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true',
    ...comment(
      "The store stays in this stage (pnpm fetch, then installs offline from it; the legacy deploy resolves again and needs the registry's metadata, which pnpm fetch doesn't keep).",
    ),
    'ENV npm_config_store_dir=/pnpm/store',
    'RUN corepack enable',
    'WORKDIR /repo',
    ...comment(
      "Dependencies first, from the lockfile alone, so they're cached across source changes.",
    ),
    'COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./',
    'RUN pnpm fetch',
    'COPY . .',
    ...files.flatMap(([path, reason]) =>
      comment(`${path}, beside dist/: ${reason}`),
    ),
    ...continued([
      `RUN pnpm install --frozen-lockfile --offline --filter "${service}..."`,
      `&& pnpm --filter "${service}..." build`,
      `&& pnpm --filter ${service} deploy --legacy --prod /out`,
      `&& cp -r ${service}/dist /out/dist`,
      ...files.map(([path]) => `&& cp -r ${service}/${path} /out/${path}`),
    ]),
    '',
    'FROM node:${NODE_VERSION}-bookworm-slim',
  );

  if (packages.length) {
    lines.push(
      ...packages.flatMap(([name, reason]) => comment(`${name}: ${reason}`)),
      ...continued([
        'RUN apt-get update',
        `&& apt-get install -y --no-install-recommends ${packages.map(([name]) => name).join(' ')}`,
        '&& rm -rf /var/lib/apt/lists/*',
      ]),
    );
  }

  lines.push(
    `ENV NODE_ENV=production PORT=${port}`,
    'WORKDIR /app',
    'COPY --from=build --chown=node:node /out ./',
    ...tools.flatMap(([name, tool]) => [
      ...comment(`${name}: ${tool.why}`),
      `COPY --from=${name} ${tool.path} /usr/local/bin/${name}`,
    ]),
    'COPY --chmod=755 infra/docker/service-entrypoint.sh /usr/local/bin/service-entrypoint',
    'USER node',
    `EXPOSE ${port}`,
    'HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \\',
    `  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/health/live').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"`,
    'ENTRYPOINT ["service-entrypoint"]',
    'CMD ["start"]',
  );
  return `${lines.join('\n')}\n`;
}

/** `opa` → `OPA_VERSION`. */
const argument = (tool: string): string =>
  `${tool.toUpperCase().replaceAll('-', '_')}_VERSION`;

/** A record's entries by key, so output doesn't depend on the YAML's order. */
function sorted<T>(record: Record<string, T>): [string, T][] {
  return Object.entries(record).sort(([a], [b]) => a.localeCompare(b));
}

/** A shell command over several lines, each after the first indented. */
function continued(parts: string[]): string[] {
  return parts.map(
    (part, index) =>
      `${index ? '  ' : ''}${part}${index < parts.length - 1 ? ' \\' : ''}`,
  );
}

/** Text as `# ` comment lines, wrapped at word boundaries. */
function comment(text: string): string[] {
  const lines: string[] = [];
  let line = '#';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (line.length > 1 && line.length + 1 + word.length > WIDTH) {
      lines.push(line);
      line = '#';
    }
    line += ` ${word}`;
  }
  lines.push(line);
  return lines;
}
