import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { parse, stringify } from 'yaml';
import { z } from 'zod';

import {
  openbaoTokenPath,
  PLATFORM_VARIABLES,
  type PlatformVariable,
} from './components/environment.js';
import { TARGETS, type TargetName } from './components/model.js';
import type { Descriptor } from './descriptor.js';
import type { ServiceEnvironment } from './environment.js';

/** Where the generated programs live, at the workspace's root. */
export const DEPLOY_DIR = 'deploy';
/** What `faber generate` was told once: the target. */
export const DEPLOY_SETTINGS = 'settings.yaml';

export const TARGET_CHOICES: { value: TargetName; description: string }[] = [
  {
    value: 'docker',
    description:
      'plain Docker on one host: containers, Traefik in front (no Kubernetes, Helm or kind)',
  },
  {
    value: 'kubernetes',
    description:
      'a Kubernetes cluster: operators for Postgres, RabbitMQ and secrets (Helm charts optional)',
  },
];

export const zDeploySettings = z.strictObject({
  target: z.enum(TARGETS),
});
export type DeploySettings = z.infer<typeof zDeploySettings>;

/** `deploy/settings.yaml`; null before the first `faber generate`. */
export async function readDeploySettings(
  root: string,
): Promise<DeploySettings | null> {
  let text: string;
  try {
    text = await readFile(join(root, DEPLOY_DIR, DEPLOY_SETTINGS), 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
  return zDeploySettings.parse(parse(text));
}

export function renderDeploySettings(settings: DeploySettings): string {
  return [
    '# How Faber deploys Aether-os (../faber/CLAUDE.md): the target `faber generate`',
    '# was told. Change it with `faber generate --target <docker|kubernetes>`.',
    stringify(settings).trimEnd(),
    '',
  ].join('\n');
}

/** The platform variables a service reads, from its built schema. */
export function platformVariables(
  environment: ServiceEnvironment,
): PlatformVariable[] {
  const reads = new Set(environment.variables.map((v) => v.name));
  return PLATFORM_VARIABLES.filter((name) => reads.has(name)).sort();
}

/** A file Faber generates, at its path under `deploy/`. */
export interface GeneratedFile {
  path: string;
  text: string;
}

const header = (command: string, from: string): string[] => [
  `// Written by \`${command}\` (faber/CLAUDE.md) from ${from}:`,
  "// don't edit it here. Change the descriptor or Faber's components, then",
  "// run it again; `faber check` fails while it's out of date.",
];

const project = (name: string, description: string, command: string) =>
  [
    `# Written by \`${command}\` (faber/CLAUDE.md): don't edit it here.`,
    stringify({
      name,
      description,
      runtime: { name: 'nodejs', options: { packagemanager: 'pnpm' } },
      main: 'index.ts',
    }).trimEnd(),
    '',
  ].join('\n');

/** `deploy/services/<service>/`: its Pulumi project and program. */
export function serviceProgram(
  descriptor: Descriptor,
  uses: PlatformVariable[],
): GeneratedFile[] {
  const { service } = descriptor;
  const command = `faber generate ${service}`;
  const dir = `services/${service}`;
  return [
    {
      path: `${dir}/Pulumi.yaml`,
      text: project(
        service,
        `${service} on Aether-os's platform (../../platform)`,
        command,
      ),
    },
    {
      path: `${dir}/index.ts`,
      text: [
        ...header(command, `${service}/faber.yaml`),
        "import { deployService } from '@aether-os/faber/components';",
        '',
        'export const { url } = await deployService({',
        `  service: '${service}',`,
        `  uses: [${uses.map((name) => `'${name}'`).join(', ')}],`,
        '});',
        '',
      ].join('\n'),
    },
  ];
}

/**
 * `deploy/platform/`: its Pulumi project, its program on the chosen
 * target (Pistis's host for the issuer, every database for its role), and
 * BOOTSTRAP.md.
 */
export function platformProgram(
  target: TargetName,
  descriptors: Descriptor[],
  uses: Record<string, PlatformVariable[]>,
): GeneratedFile[] {
  const pistis = descriptors.find((d) => d.service === 'pistis');
  if (!pistis?.route) {
    throw new Error(
      'Pistis needs a descriptor with a route: every service verifies tokens with its issuer',
    );
  }
  const databases = descriptors
    .flatMap((d) => (d.database ? [d.database] : []))
    .sort();
  const command = 'faber generate';
  return [
    {
      path: 'platform/Pulumi.yaml',
      text: project(
        'platform',
        `Aether-os's shared platform, on ${target}`,
        command,
      ),
    },
    {
      path: 'platform/index.ts',
      text: [
        ...header(command, 'every faber.yaml'),
        "import { deployPlatform } from '@aether-os/faber/components';",
        '',
        'export const { platform } = deployPlatform({',
        `  target: '${target}',`,
        `  pistisHost: '${pistis.route.host}',`,
        '  databases: [',
        ...databases.map((database) => `    '${database}',`),
        '  ],',
        '});',
        '',
      ].join('\n'),
    },
    {
      path: 'platform/BOOTSTRAP.md',
      text: bootstrap(target, descriptors, uses),
    },
  ];
}

/**
 * The steps a person follows once per environment between the platform's
 * first `pulumi up` (OpenBao running, sealed) and the services' first
 * deployment (CLAUDE.md, Bootstrapping OpenBao). Faber runs none of them.
 */
function bootstrap(
  target: TargetName,
  descriptors: Descriptor[],
  uses: Record<string, PlatformVariable[]>,
): string {
  const bao =
    target === 'docker'
      ? 'docker exec -it aether-openbao bao'
      : 'kubectl exec -it -n aether openbao-0 -- bao';
  const paths: [string, string, string][] = [];
  for (const descriptor of [...descriptors].sort((a, b) =>
    a.service.localeCompare(b.service),
  )) {
    for (const [variable, path] of Object.entries(descriptor.secrets)) {
      paths.push([path, descriptor.service, variable]);
    }
    if (uses[descriptor.service]?.includes('OPENBAO_TOKEN')) {
      paths.push([
        openbaoTokenPath(descriptor.service),
        descriptor.service,
        'OPENBAO_TOKEN',
      ]);
    }
  }
  paths.sort(([a], [b]) => a.localeCompare(b));

  const lines = [
    "<!-- Written by `faber generate` from every faber.yaml (../../faber/CLAUDE.md): don't edit it here. -->",
    '',
    '# Bootstrapping OpenBao',
    '',
    `Once per environment, on the **${target}** target, between the platform's first \`pulumi up\` (OpenBao running, sealed) and the services' first deployment. Faber runs none of these steps, and no value below ever passes through Faber, the repository, Pulumi's config or a chat.`,
    '',
    `Every command runs \`bao\` inside OpenBao's container: \`${bao} …\` (with \`-e BAO_ADDR=http://127.0.0.1:8200\` if it isn't set there).`,
    '',
    '1. **Initialize** it, and keep the unseal keys and the root token offline, split between people:',
    '',
    '   ```bash',
    `   ${bao} operator init`,
    '   ```',
    '',
    `2. **Unseal** it with the threshold of keys (again after every restart: OpenBao starts sealed):`,
    '',
    '   ```bash',
    `   ${bao} operator unseal   # once per key`,
    '   ```',
    '',
    '3. **Enable the KV engine** the services read from, as the root token (`bao login`):',
    '',
    '   ```bash',
    `   ${bao} secrets enable -path=secret kv-v2`,
    '   ```',
    '',
  ];
  if (target === 'kubernetes') {
    lines.push(
      "4. **Let External Secrets read the platform's secrets** with Kubernetes auth:",
      '',
      '   ```bash',
      `   ${bao} auth enable kubernetes`,
      `   ${bao} write auth/kubernetes/config kubernetes_host=https://kubernetes.default.svc`,
      `   echo 'path "secret/data/platform/*" { capabilities = ["read"] }' | ${bao} policy write external-secrets -`,
      `   ${bao} write auth/kubernetes/role/external-secrets bound_service_account_names=external-secrets bound_service_account_namespaces=external-secrets policies=external-secrets ttl=1h`,
      '   ```',
      '',
    );
  } else {
    lines.push(
      "4. **Give the person who deploys a token** that reads the platform's secrets (Pulumi reads them with it, from `BAO_TOKEN`, and keeps them encrypted in its state):",
      '',
      '   ```bash',
      `   echo 'path "secret/data/platform/*" { capabilities = ["read"] }' | ${bao} policy write deployer -`,
      `   ${bao} token create -policy=deployer -period=24h`,
      '   ```',
      '',
    );
  }
  lines.push(
    '5. **Load the secrets** the descriptors name, each under `value`:',
    '',
    '   ```bash',
    `   ${bao} kv put secret/<path> value=-   # reads the value from stdin`,
    '   ```',
    '',
    '   | Path | Service | Variable |',
    '   |---|---|---|',
    ...paths.map(
      ([path, service, variable]) =>
        `   | \`${path}\` | ${service} | \`${variable}\` |`,
    ),
    '',
    '   A service that reads `OPENBAO_TOKEN` gets a token for its own policy, made with `bao token create -policy=<service> -period=768h` (open question 1 in `faber/CLAUDE.md`).',
    '',
    '6. **Tell the platform**, and deploy it again:',
    '',
    '   ```bash',
    '   pulumi config set aether:openbaoBootstrapped true && pulumi up   # in deploy/platform',
    '   ```',
    '',
    '7. **Revoke the root token** (`bao token revoke <root token>`) and keep an admin path for people, through their own sign-in.',
    '',
    `8. **Deploy the services** in the order \`faber list --order\` prints${target === 'docker' ? ', with `BAO_TOKEN` set to the token of step 4' : ''}.`,
    '',
  );
  const pistis = descriptors.find((d) => d.service === 'pistis');
  if (pistis?.secrets.ROOT_ACCOUNT_PASSWORD) {
    lines.push(
      `9. **Sign in with the root account** at \`https://${pistis.route?.host ?? 'auth'}.<domain>/setup\` (Pistis; login \`root\`, the password at \`${pistis.secrets.ROOT_ACCOUNT_PASSWORD}\`), create your own account there, then **disable the root account** on the same page. Sign in with your own account and create your organization (\`../../pistis/CLAUDE.md\`, Root account). To get back in later, put a new password at that path and deploy Pistis again: that updates the root account and enables it.`,
      '',
    );
  }
  return lines.join('\n');
}
