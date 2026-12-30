import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { parse, stringify } from 'yaml';
import { z } from 'zod';

import {
  clientSecretPath,
  OPA_CLIENT,
  pistisClients,
  type PistisClientSpec,
  POLICY_SERVICE,
} from './components/clients.js';
import {
  needsOpenBao,
  openbaoTokenPath,
  ownSecretPaths,
  PLATFORM_VARIABLES,
  type PlatformVariable,
} from './components/environment.js';
import {
  BACKUP_SECRET_PATH,
  ERASURE_LEDGER_SECRET_PATH,
  OPENBAO_SNAPSHOT_IDENTITY,
  OPENBAO_SNAPSHOT_TOKEN_PATH,
  type RoomsSpec,
  type StorageSpec,
  TARGETS,
  type TargetName,
} from './components/model.js';
import {
  BACKUP_RETENTION_DAYS,
  LIVEKIT_RTC_TCP_PORT,
  LIVEKIT_RTC_UDP_PORT,
} from './components/target.js';
import { DOCKER_IMAGES } from './components/docker.js';
import type { Descriptor } from './descriptor.js';
import { drillScript } from './drill.js';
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

/** A value as TypeScript, the way Prettier formats it (`deploy/.prettierrc`). */
function literal(value: unknown, indent: string): string {
  if (typeof value === 'string') return `'${value.replace(/['\\]/g, '\\$&')}'`;
  if (typeof value !== 'object' || value === null) return String(value);
  if (Array.isArray(value)) {
    const line = `[${value.map((item) => literal(item, indent)).join(', ')}]`;
    return line;
  }
  const inner = `${indent}  `;
  const entries = Object.entries(value).filter(([, v]) => v !== undefined);
  return `{\n${entries.map(([key, v]) => `${inner}${key}: ${literal(v, inner)},`).join('\n')}\n${indent}}`;
}

/** `name: [...]` on one line when it fits in Prettier's 80 columns, else one item a line. */
function listProperty(name: string, items: string[], indent: string): string[] {
  const line = `${indent}${name}: [${items.map((item) => `'${item}'`).join(', ')}],`;
  if (line.length <= 80) return [line];
  return [
    `${indent}${name}: [`,
    ...items.map((item) => `${indent}  '${item}',`),
    `${indent}],`,
  ];
}

/**
 * `deploy/services/<service>/`: its Pulumi project and program; Pistis's
 * lists every client it serves (`PISTIS_CLIENTS`), from every descriptor.
 */
export function serviceProgram(
  descriptor: Descriptor,
  uses: PlatformVariable[],
  clients: PistisClientSpec[] = [],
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
        ...header(
          command,
          uses.includes('PISTIS_CLIENTS')
            ? 'every faber.yaml'
            : `${service}/faber.yaml`,
        ),
        "import { deployService } from '@aether-os/faber/components';",
        '',
        'export const { url } = await deployService({',
        `  service: '${service}',`,
        ...listProperty('uses', uses, '  '),
        ...(uses.includes('PISTIS_CLIENTS')
          ? [
              "  // PISTIS_CLIENTS: every descriptor's pistisClient (mobile apps' too), the platform OPA's and Keramos's.",
              '  pistisClients: [',
              ...clients.map((client) => `    ${literal(client, '    ')},`),
              '  ],',
            ]
          : []),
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
  const themis = descriptors.find((d) => d.service === POLICY_SERVICE);
  const storage = storageOf(descriptors);
  const rooms = roomsOf(descriptors);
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
        ...(themis ? [`  themisPort: ${themis.port},`] : []),
        ...(storage ? [`  storage: ${literal(storage, '  ')},`] : []),
        ...(rooms ? [`  rooms: ${literal(rooms, '  ')},`] : []),
        '});',
        '',
      ].join('\n'),
    },
    {
      path: 'platform/BOOTSTRAP.md',
      text: bootstrap(target, descriptors, uses),
    },
    {
      path: 'platform/RESTORE.md',
      text: restore(target, databases, Boolean(storage)),
    },
    {
      path: 'platform/drill.sh',
      text: drillScript({
        target,
        databases,
        files: Boolean(storage),
        images: {
          postgres: DOCKER_IMAGES.postgres,
          openbao: DOCKER_IMAGES.openbao,
        },
      }),
    },
  ];
}

/** Loculus's files' host (Proposal): signed URLs point there. */
export const STORAGE_HOST = 'files';

/**
 * The platform's storage (Proposal: RustFS), from the descriptor of the
 * service that reads `S3_ENDPOINT` from the platform (Loculus): its access
 * key's id from `config.S3_ACCESS_KEY_ID`, its secret's path from
 * `secrets.S3_SECRET_ACCESS_KEY`. None without such a descriptor.
 */
export function storageOf(descriptors: Descriptor[]): StorageSpec | undefined {
  const loculus = descriptors.find(
    (d) => d.config.S3_ACCESS_KEY_ID && d.secrets.S3_SECRET_ACCESS_KEY,
  );
  return loculus
    ? {
        host: STORAGE_HOST,
        // Loculus's `S3_BUCKET`, or its schema's default.
        bucket: loculus.config.S3_BUCKET ?? 'loculus',
        accessKeyId: loculus.config.S3_ACCESS_KEY_ID,
        secretPath: loculus.secrets.S3_SECRET_ACCESS_KEY,
      }
    : undefined;
}

/** The rooms' host (Proposal): LiveKit's signalling, for browsers and Echo. */
export const ROOMS_HOST = 'rooms';

/** Where LiveKit's webhooks arrive at Synaxis. */
export const LIVEKIT_WEBHOOK_PATH = '/v1/livekit/webhook';

/**
 * The platform's media server for rooms (Proposal: LiveKit), from the
 * descriptor of the service that holds its key (Synaxis): the key's name
 * from `config.LIVEKIT_API_KEY`, its secret's path from
 * `secrets.LIVEKIT_API_SECRET`, and its webhooks back to it. None without
 * such a descriptor.
 */
export function roomsOf(descriptors: Descriptor[]): RoomsSpec | undefined {
  const owner = descriptors.find(
    (d) => d.config.LIVEKIT_API_KEY && d.secrets.LIVEKIT_API_SECRET,
  );
  return owner
    ? {
        host: ROOMS_HOST,
        apiKey: owner.config.LIVEKIT_API_KEY,
        secretPath: owner.secrets.LIVEKIT_API_SECRET,
        webhook: {
          service: owner.service,
          port: owner.port,
          path: LIVEKIT_WEBHOOK_PATH,
        },
      }
    : undefined;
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
  // Without a terminal, for commands in a pipe.
  const baoIn = bao.replace(' -it ', ' -i ');
  const paths: [string, string, string][] = [];
  for (const descriptor of [...descriptors].sort((a, b) =>
    a.service.localeCompare(b.service),
  )) {
    for (const [variable, path] of Object.entries(descriptor.secrets)) {
      paths.push([path, descriptor.service, variable]);
    }
  }
  // The NestJS services that sign in to OpenBao, each with its own policy:
  // what it loads when it starts (Krepis's loadOwnSecrets).
  const clients = pistisClients(descriptors);
  const signIn = [...descriptors]
    .sort((a, b) => a.service.localeCompare(b.service))
    .filter((d) => needsOpenBao(d, uses[d.service] ?? []))
    .map((d) => ({
      service: d.service,
      // The erasure ledger's key too, whether or not the stack has one: a
      // policy may name a path nobody wrote.
      paths: Object.values(
        ownSecretPaths(d, uses[d.service] ?? [], clients, true),
      ),
      tenants: (uses[d.service] ?? []).includes('OPENBAO_TOKEN'),
    }));

  if (descriptors.some((d) => d.service === POLICY_SERVICE)) {
    paths.push([
      OPA_CLIENT.secretPath ?? clientSecretPath(OPA_CLIENT.id),
      'platform (OPA)',
      'its Pistis client, `opa`',
    ]);
  }
  const storage = storageOf(descriptors);
  if (storage) {
    paths.push([storage.secretPath, 'platform (RustFS)', 'its secret key']);
  }
  const rooms = roomsOf(descriptors);
  if (rooms) {
    paths.push([rooms.secretPath, 'platform (LiveKit)', 'its API secret']);
  }
  paths.push([
    BACKUP_SECRET_PATH,
    'platform (backups, with aether:backup; a copy offline with the unseal keys)',
    'its secret key',
  ]);
  // The erasure ledger's key (../../docs/backups.md, Deletions), for the
  // services that erase.
  const ledgerServices = descriptors
    .filter((d) =>
      (uses[d.service] ?? []).includes('ERASURE_LEDGER_SECRET_ACCESS_KEY'),
    )
    .map((d) => d.service)
    .sort();
  if (ledgerServices.length) {
    paths.push([
      ERASURE_LEDGER_SECRET_PATH,
      `${ledgerServices.join(', ')} (the erasure ledger, with \`aether:backup.ledgerAccessKeyId\`)`,
      'ERASURE_LEDGER_SECRET_ACCESS_KEY',
    ]);
  }
  paths.sort(([a, b], [c, d]) => a.localeCompare(c) || b.localeCompare(d));
  // What the platform starts once it can read its secrets.
  const starts = [
    ...(storage ? ['RustFS, for Loculus’s files'] : []),
    ...(rooms
      ? [
          `LiveKit, for Synaxis’s rooms (its media on the host’s ports ${LIVEKIT_RTC_TCP_PORT}/tcp and ${LIVEKIT_RTC_UDP_PORT}/udp: open them in the firewall)`,
        ]
      : []),
    ...(descriptors.some((d) => d.service === POLICY_SERVICE)
      ? [
          `the shared OPA, with TLS (\`aether:${target === 'docker' ? 'tlsEmail' : 'tlsIssuer'}\`: its token URL must be https)`,
        ]
      : []),
    'the backups, with `aether:backup` (RESTORE.md)',
  ];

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
      `   echo 'path "secret/data/platform/*" { capabilities = ["read"] }' | ${baoIn} policy write external-secrets -`,
      `   ${bao} write auth/kubernetes/role/external-secrets bound_service_account_names=external-secrets bound_service_account_namespaces=external-secrets policies=external-secrets ttl=1h`,
      '   ```',
      '',
    );
  } else {
    lines.push(
      "4. **Give the person who deploys a token** that reads the platform's secrets (Pulumi reads them with it, from `BAO_TOKEN`, and keeps them encrypted in its state):",
      '',
      '   ```bash',
      `   echo 'path "secret/data/platform/*" { capabilities = ["read"] }' | ${baoIn} policy write deployer -`,
      `   ${bao} token create -policy=deployer -period=24h`,
      '   ```',
      '',
    );
  }
  if (signIn.length) {
    const policy = ({ service, paths: own }: (typeof signIn)[number]) =>
      `   printf '${[...new Set(own)]
        .sort()
        .map((path) => `path "secret/data/${path}" { capabilities = ["read"] }`)
        .join('\\n')}' | ${baoIn} policy write ${service} -`;
    lines.push(
      target === 'kubernetes'
        ? "   Then **a policy and a Kubernetes role for each service that loads secrets** (Proposal): the role is named after the service and bound to its own service account, which the service signs in with when it starts (`OPENBAO_ROLE`, Krepis's `loadOwnSecrets`), and its policy reads only its own paths. `aether` is the default namespace (`aether:namespace`):"
        : "   Then **a policy and a token for each service that loads secrets** (Proposal): its policy reads only its own paths, and its token (periodic: the service renews it) goes into OpenBao at `platform/services/<service>/openbao-token`, the one value Pulumi gives the service (`OPENBAO_TOKEN`); it loads the rest itself when it starts (Krepis's `loadOwnSecrets`):",
      '',
      '   ```bash',
      ...signIn.flatMap((entry) => [
        ...(entry.paths.length ? [policy(entry)] : []),
        target === 'kubernetes'
          ? `   ${bao} write auth/kubernetes/role/${entry.service} bound_service_account_names=${entry.service} bound_service_account_namespaces=aether policies=${entry.service} ttl=1h`
          : `   ${baoIn} token create -policy=${entry.service} -period=768h -field=token | ${baoIn} kv put secret/${openbaoTokenPath(entry.service)} value=-`,
      ]),
      '   ```',
      '',
    );
    const tenants = signIn.filter((entry) => entry.tenants);
    if (tenants.length) {
      lines.push(
        tenants.length === 1
          ? `   ${tenants[0].service} also reads and writes tenants' secrets (Krepis's \`SecretStore\`, with the same token): add those paths to its policy, as its \`CLAUDE.md\` names them (open question 1).`
          : `   ${tenants.map((entry) => entry.service).join(', ')} also read and write tenants' secrets (Krepis's \`SecretStore\`, with the same token): add those paths to their policies, as their \`CLAUDE.md\` files name them (open question 1).`,
        '',
      );
    }
  }
  // OpenBao's snapshots (../../docs/backups.md, step 2): a policy that
  // takes only them, and the identity that holds it.
  const snapshotPolicy = `   echo 'path "sys/storage/raft/snapshot" { capabilities = ["read"] }' | ${baoIn} policy write ${OPENBAO_SNAPSHOT_IDENTITY} -`;
  lines.push(
    "   With backups (`aether:backup`, RESTORE.md), **OpenBao's snapshots** sign in with a policy that may take only them:",
    '',
    '   ```bash',
    snapshotPolicy,
    target === 'kubernetes'
      ? `   ${bao} write auth/kubernetes/role/${OPENBAO_SNAPSHOT_IDENTITY} bound_service_account_names=${OPENBAO_SNAPSHOT_IDENTITY} bound_service_account_namespaces=aether policies=${OPENBAO_SNAPSHOT_IDENTITY} ttl=15m`
      : `   ${baoIn} token create -policy=${OPENBAO_SNAPSHOT_IDENTITY} -period=768h -field=token | ${baoIn} kv put secret/${OPENBAO_SNAPSHOT_TOKEN_PATH} value=-`,
    '   ```',
    '',
  );
  if (ledgerServices.length) {
    lines.push(
      `   With backups, **the erasure ledger** (Proposal, \`../../docs/backups.md\`, Deletions): ${ledgerServices.join(' and ')} write each erasure to the bucket's \`<prefix>erasures/\`, so a restore re-applies them (RESTORE.md, step 2). Make them a key of their own at the storage provider, allowed only to write objects under \`<bucket>/<prefix>erasures/\` (never to read, list or delete: the backups stay out of their reach), set its id as \`aether:backup.ledgerAccessKeyId\` and its secret at \`${ERASURE_LEDGER_SECRET_PATH}\` (step 5; their policies above read it). Without it they keep no ledger.`,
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
    '   Pistis reads every Pistis client’s secret too (`platform/pistis-clients/…`, in `PISTIS_CLIENTS`): make each at least 16 characters that are safe inside a JSON string, such as `openssl rand -hex 32`.',
    '',
    `6. **Tell the platform**, and deploy it again${starts.length ? `: that also starts ${starts.join(' and ')}` : ''}${target === 'docker' ? ' (with `BAO_TOKEN` set to the token of step 4)' : ''}:`,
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

/**
 * The person's steps to bring the platform back to one moment from its
 * backups (../../docs/backups.md, Restoring), for the target and the
 * deployment's databases. Faber runs none of them.
 */
function restore(
  target: TargetName,
  databases: string[],
  files: boolean,
): string {
  const docker = target === 'docker';
  const psql = docker
    ? 'docker exec -i aether-postgres psql -U postgres'
    : 'kubectl exec -i -n aether aether-postgres-1 -- psql -U postgres';
  const bao = docker
    ? 'docker exec -it aether-openbao bao'
    : 'kubectl exec -it -n aether openbao-0 -- bao';
  const step = (() => {
    let n = 0;
    return (text: string) => `${++n}. ${text}`;
  })();
  const lines = [
    "<!-- Written by `faber generate` from every faber.yaml (../../faber/CLAUDE.md): don't edit it here. -->",
    '',
    '# Restoring the platform',
    '',
    `How to bring this deployment, on the **${target}** target, back to one moment from its backups (\`aether:backup\`, \`../../docs/backups.md\`): every service's database, Loculus's files and OpenBao together, never one service or one organization alone. Backups are kept ${BACKUP_RETENTION_DAYS} days by default (\`aether:backup.retentionDays\`). Faber runs none of these steps.`,
    '',
    "You need: the backup bucket's credentials (kept offline with OpenBao's unseal keys, since OpenBao may be what was lost), the unseal keys themselves, and `rclone` with the remote `backup` set up for the bucket (`rclone config`).",
    '',
    `The databases: ${databases.map((d) => `\`${d}\``).join(', ')}.`,
    '',
    step(
      '**Choose the moment**, in UTC: the last moment before the data was lost or damaged, or the latest backup after losing the host or cluster. Every step below uses it (`$MOMENT`, e.g. `2026-12-29T10:00:00Z`).',
    ),
    '',
    step(
      '**List what was erased since**: a restore brings it back. The erasure ledger (with `aether:backup.ledgerAccessKeyId`) has every account Pistis erased and every organization and project Polis deleted, or whose deletion was asked or cancelled, one object each, named by time; take those from the moment on:',
    ),
    '',
    '   ```bash',
    `   after=$(date -u -d "$MOMENT" +%Y%m%dT%H%M%S)`,
    '   rclone lsf backup:<bucket>/<prefix>erasures/ | awk -v after="$after" \'$0 >= after\' |',
    '     while read -r name; do rclone cat "backup:<bucket>/<prefix>erasures/$name"; done > erasures.jsonl',
    '   ```',
    '',
    '   Each line is one erasure: its `eventType` (`user.deleted`, `organization.deletion-requested`, `organization.deletion-cancelled`, `organization.deleted`, `project.deleted`), `occurredAt` and the IDs (`payload`). Without a ledger, or to cross-check it, ask the damaged databases while they can still be read:',
    '',
    '   ```bash',
    `   ${psql} -d pistis -c "SELECT id FROM users WHERE status = 'deleted' AND deleted_at > '$MOMENT'"`,
    `   ${psql} -d polis -c "SELECT id, status FROM organizations WHERE deletion_requested_at > '$MOMENT'"`,
    '   ```',
    '',
    "   (Projects deleted since leave no row: only the ledger, or Mnemon's audit log, has them.)",
    '',
    step(
      docker
        ? '**Stop the services** (their containers: `docker stop` each `aether-<service>-<n>`), so nothing writes while the data is replaced. Leave OpenBao and RabbitMQ running.'
        : '**Stop the services**: `kubectl scale deployment -n aether --all --replicas=0`, so nothing writes while the data is replaced.',
    ),
    '',
    step(
      "**OpenBao**, only if it was lost (its data, or the whole host or cluster): its newest snapshot taken before the moment, restored into a fresh OpenBao. Initialize the fresh one (`bao operator init`, keys thrown away after), unseal it with those new keys, restore with the new root token, then it's the old OpenBao: unseal it with the **original** keys kept offline.",
    ),
    '',
    '   ```bash',
    '   rclone lsf backup:<bucket>/<prefix>openbao/   # pick the newest before $MOMENT',
    '   rclone copy backup:<bucket>/<prefix>openbao/<name> .',
    `   ${docker ? 'docker cp <name> aether-openbao:/tmp/openbao.snap' : 'kubectl cp <name> aether/openbao-0:/tmp/openbao.snap'}`,
    `   ${bao} operator raft snapshot restore -force /tmp/openbao.snap   # BAO_TOKEN: the fresh one's root token`,
    `   ${bao} operator unseal   # once per original key`,
    '   ```',
    '',
  ];
  if (docker) {
    lines.push(
      step(
        '**Postgres**: the newest base backup taken before the moment (each is named for when it started), unpacked into an empty data volume:',
      ),
      '',
      '   ```bash',
      '   rclone lsf backup:<bucket>/<prefix>postgres/   # pick the newest name before $MOMENT',
      '   rclone copy backup:<bucket>/<prefix>postgres/<name> ./base',
      '   docker stop aether-postgres aether-postgres-backup',
      '   docker run --rm -v aether-postgres:/data -v "$PWD/base:/base:ro" alpine sh -c \'find /data -mindepth 1 -delete && tar -xzf /base/base.tar.gz -C /data && mkdir -p /data/pg_wal && tar -xzf /base/pg_wal.tar.gz -C /data/pg_wal && chown -R 999:999 /data\'',
      '   docker start aether-postgres aether-postgres-backup',
      '   ```',
      '',
      '   The data comes back as it was when that backup was taken (no point-in-time recovery on Docker), roles and passwords with it.',
      '',
    );
  } else {
    lines.push(
      step(
        "**Postgres**: a new cluster recovered from the bucket to the moment (CloudNativePG's `bootstrap.recovery`), which then replaces the old one. Write it beside the old one:",
      ),
      '',
      '   ```yaml',
      '   apiVersion: postgresql.cnpg.io/v1',
      '   kind: Cluster',
      '   metadata: { name: aether-postgres-restored, namespace: aether }',
      '   spec:',
      '     instances: 1',
      "     imageName: <the platform cluster's image>",
      '     storage: { size: <its size> }',
      '     bootstrap:',
      '       recovery:',
      '         source: aether-postgres',
      '         recoveryTarget: { targetTime: "$MOMENT" }',
      '     externalClusters:',
      '       - name: aether-postgres',
      "         barmanObjectStore: <the platform cluster's spec.backup.barmanObjectStore>",
      '   ```',
      '',
      "   Once it's ready, check it (step 11's counts), then delete the old cluster and recreate `aether-postgres` from the restored one the same way (`source: aether-postgres-restored`, its own backups), or point the services' `DATABASE_URL` hosts at `aether-postgres-restored-rw` until then. Roles and passwords come back with it.",
      '',
    );
  }
  if (files) {
    lines.push(
      step(
        "**Loculus's files**, as they were at the moment (the backup bucket keeps every version for the retention period):",
      ),
      '',
      '   ```bash',
      `   rclone sync backup:<bucket>/<prefix>files files:loculus --s3-version-at "$MOMENT"   # files: Loculus's storage`,
      '   ```',
      '',
    );
  }
  lines.push(
    step(
      docker
        ? '**RabbitMQ**: empty it (the services declare their queues again when they start): `docker exec aether-rabbitmq rabbitmqctl list_queues -q name | xargs -r -n1 docker exec aether-rabbitmq rabbitmqctl delete_queue`.'
        : "**RabbitMQ**: empty it (the services declare their queues again when they start): `kubectl exec -n aether aether-rabbitmq-server-0 -- sh -c 'rabbitmqctl list_queues -q name | xargs -r -n1 rabbitmqctl delete_queue'`.",
    ),
    '',
    step(
      "**Send the last hour's events again**: in every database, mark the outbox's recently published events as unpublished; the services' relays send them again and every consumer drops the ones it had already handled (inboxes remember 30 days):",
    ),
    '',
    '   ```bash',
    `   for db in ${databases.join(' ')}; do`,
    `     ${psql} -d "$db" -c "UPDATE outbox SET published_at = NULL WHERE published_at > timestamptz '$MOMENT' - interval '1 hour'"`,
    '   done',
    '   ```',
    '',
    step(
      `**Start the services** in the order \`faber list --order\` prints (${docker ? '`docker start`, or `pulumi up` in each' : '`pulumi up` in each, which scales them back'}); their migrations run first, bringing an older schema forward.`,
    ),
    '',
    step(
      "**Re-apply the erasures** of step 2, in their order: each `user.deleted` with Pistis's `DELETE /v1/users/{userId}` (a platform token with `platform:manage`); an organization deleted since whose deletion was asked before the moment comes back `deleting` past its grace period, and Polis deletes it again by itself; one whose deletion was asked since (and not cancelled after) is asked again by its owners, with a new grace period (`../../docs/backups.md`, open question 4); each `project.deleted` by an owner or admin, archiving the project and deleting it again (Atlas). Every service then purges what it held for them again. Re-applying writes them to the ledger again, which is harmless.",
    ),
    '',
    step(
      "**Check** it: every service's `/health` answers `200`; the main tables' row counts are close to what they were; a few of Loculus's files download and match their SHA-256; a person signs in. Then tell the organizations what happened after the moment and is lost. Record the date and how long it took.",
    ),
    '',
    '## Drills',
    '',
    `Monthly, and after any change to how backups are taken, run the drill (\`drill.sh\`, beside this file): it restores the newest backups into throwaway copies beside the live platform (${docker ? 'containers named `aether-drill-*`, without a network' : 'a CloudNativePG cluster `aether-drill` recovered from the bucket, and a pod `aether-drill-openbao`'}), checks every database, a sample of Loculus's files and OpenBao's snapshot, writes the result and the time it took to the bucket's \`drills/\`, and removes the copies. It exits 1 when a check failed.`,
    '',
    '```bash',
    'BACKUP_PATH=<bucket>/<prefix> DRILL_UNSEAL_KEYS=<a file with the original keys> bash deploy/platform/drill.sh',
    '```',
    '',
    "It doesn't start the services: once a year, or after a large change, restore into a separate stack following the steps above, and run the e2e flow against it (`pnpm --filter @aether-os/e2e flow`).",
    '',
  );
  return lines.join('\n');
}
