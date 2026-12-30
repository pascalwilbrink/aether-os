import { createHash } from 'node:crypto';

import type * as pulumi from '@pulumi/pulumi';

import type {
  BackupSpec,
  EnvVar,
  PlatformOutputs,
  RoomsSpec,
  RouteSpec,
  WorkloadSpec,
} from './model.js';

/**
 * What a target makes for one service (CLAUDE.md, Components and targets).
 * `AetherService` calls it in this order: route, database, bus account,
 * secrets, migrations, workload. A target never knows a particular service.
 */
export interface ServiceTarget {
  /** A database owned by its own role; returns the secret with `username` and `password`. */
  database(service: string, database: string): string;
  /** A bus account limited by `busPermissions`; returns the secret with `username` and `password`. */
  busAccount(service: string): string;
  /** An app's `secrets` variables from OpenBao paths; returns the secret holding each under its name. */
  secrets(service: string, paths: Record<string, string>): string;
  /**
   * How a NestJS service signs in to OpenBao to load its own secrets when
   * it starts (Krepis's `loadOwnSecrets`): its variables. Kubernetes: a
   * service account and `OPENBAO_ROLE` (Kubernetes auth); Docker: its own
   * token, read by Pulumi (`OPENBAO_TOKEN`).
   */
  openbaoIdentity(service: string): EnvVar[];
  /** A called service's URL inside the deployment. */
  serviceUrl(service: string): string;
  /** The public route; returns its URL. Called before `workload`. */
  route(route: RouteSpec): string;
  /** The image run once with `migrate`, finished before the workload changes. */
  migrationJob(spec: WorkloadSpec): pulumi.Resource;
  /** The service's containers. */
  workload(
    spec: WorkloadSpec,
    options: { public: boolean; after: pulumi.Resource[] },
  ): void;
}

/**
 * A service's RabbitMQ permissions (Proposal): everything under its own
 * name (`<service>.events`, `.commands` and its queues `<service>.*`), plus
 * what Krepis does with others' names: a consumer declares and binds to
 * another service's `.events` exchange, a sender declares and publishes to
 * the receiver's `.commands`, and retries go through the default exchange.
 * Narrower needs the services' subscriptions in the descriptor (open
 * question 6).
 */
export function busPermissions(service: string): {
  configure: string;
  write: string;
  read: string;
} {
  const own = `${service.replaceAll('-', '\\-')}\\..*`;
  return {
    configure: `^(${own}|[a-z0-9-]+\\.events|[a-z0-9-]+\\.commands)$`,
    write: `^(${own}|[a-z0-9-]+\\.commands|amq\\.default)$`,
    read: `^(${own}|[a-z0-9-]+\\.events)$`,
  };
}

/** `512Mi` → 512, `1Gi` → 1024 (MiB). */
export function mebibytes(memory: string): number {
  const match = /^(\d+)(Mi|Gi)$/.exec(memory);
  if (!match) throw new Error(`Not a memory size: ${memory}`);
  return Number(match[1]) * (match[2] === 'Gi' ? 1024 : 1);
}

/** `250m` → `0.25`, `1` → `1` (CPUs). */
export function cpus(cpu: string): string {
  return cpu.endsWith('m') ? String(Number(cpu.slice(0, -1)) / 1000) : cpu;
}

/** A short, stable suffix for a value (a Job per image). */
export const shortHash = (value: string): string =>
  createHash('sha256').update(value).digest('hex').slice(0, 8);

const PLACEHOLDER = /\{([A-Za-z][A-Za-z0-9_]*)\}/g;

/** The `{key}` placeholders of an environment template, in order. */
export const placeholders = (template: string): string[] =>
  [...template.matchAll(PLACEHOLDER)].map((match) => match[1]);

/** A template with each placeholder replaced (values taken literally). */
export const fillTemplate = (
  template: string,
  value: (key: string) => string,
): string => template.replace(PLACEHOLDER, (_, key: string) => value(key));

/** A public route's address. */
export const routeUrl = (
  scheme: string,
  domain: string,
  route: RouteSpec,
): string => `${scheme}://${route.host}.${domain}${route.path}`;

/** The variable the platform's OPA reads its client secret from. */
export const OPA_SECRET_VARIABLE = 'OPA_CLIENT_SECRET';

/** The platform's OPA's port (its API, `/health`). */
export const OPA_PORT = 8181;

/**
 * The platform's OPA's configuration (CLAUDE.md, Decisions: one shared
 * OPA; `../../../infra/opa/config.yaml` is the local equivalent): Themis's
 * one bundle, with OPA's own token from Pistis (client credentials, the
 * `opa` client; OPA asks for it only over https), its secret from the
 * environment (OPA substitutes `${…}` in its configuration), and the last
 * bundle kept, so a restart without Themis still decides with it.
 */
export function opaConfig(themisUrl: string, pistisIssuer: string): string {
  return JSON.stringify({
    services: {
      themis: {
        url: `${themisUrl}/v1`,
        credentials: {
          oauth2: {
            token_url: `${pistisIssuer}/token`,
            client_id: 'opa',
            client_secret: `\${${OPA_SECRET_VARIABLE}}`,
            scopes: ['platform:read'],
          },
        },
      },
    },
    bundles: {
      aether: {
        service: 'themis',
        resource: 'bundles/aether',
        persist: true,
        polling: { min_delay_seconds: 10, max_delay_seconds: 30 },
      },
    },
    persistence_directory: '/var/opa',
  });
}

/** The arguments the platform's OPA runs with. */
export const opaArgs = (configFile: string): string[] => [
  'run',
  '--server',
  `--addr=0.0.0.0:${OPA_PORT}`,
  '--log-level=info',
  `--config-file=${configFile}`,
];

/** The variables RustFS reads its keys from. */
export const RUSTFS_ACCESS_VARIABLE = 'RUSTFS_ACCESS_KEY';
export const RUSTFS_SECRET_VARIABLE = 'RUSTFS_SECRET_KEY';

/** RustFS's S3 API port. */
export const RUSTFS_PORT = 9000;

/**
 * LiveKit's ports: its API and signalling (behind the route), and the media
 * it carries itself, TCP and one UDP port (single-port mode), which can't go
 * through an HTTP ingress and are published on the host.
 */
export const LIVEKIT_PORT = 7880;
export const LIVEKIT_RTC_TCP_PORT = 7881;
export const LIVEKIT_RTC_UDP_PORT = 7882;

/** The variable LiveKit reads its keys from (`<key>: <secret>`). */
export const LIVEKIT_KEYS_VARIABLE = 'LIVEKIT_KEYS';

/**
 * LiveKit's configuration (`LIVEKIT_CONFIG`; JSON is YAML): its ports, the
 * host's public address found by STUN for media, webhooks signed with the
 * API key, and rooms kept until Synaxis closes them. Single node (no
 * Redis), so no egress yet (CLAUDE.md, open questions).
 */
export function livekitConfig(spec: RoomsSpec, webhookUrl: string): string {
  return JSON.stringify({
    port: LIVEKIT_PORT,
    rtc: {
      tcp_port: LIVEKIT_RTC_TCP_PORT,
      udp_port: LIVEKIT_RTC_UDP_PORT,
      use_external_ip: true,
    },
    webhook: { api_key: spec.apiKey, urls: [webhookUrl] },
    room: { empty_timeout: 3600 },
  });
}

/** How long backups are kept, by default (../../../docs/backups.md). */
export const BACKUP_RETENTION_DAYS = 35;
/** Docker: hours between Postgres's base backups, by default. */
export const BACKUP_INTERVAL_HOURS = 6;
/** The variable holding the backup bucket's secret key, where it's needed. */
export const BACKUP_SECRET_VARIABLE = 'BACKUP_SECRET_ACCESS_KEY';
/** The variable holding Loculus's storage's secret key, for the copy. */
export const FILES_SECRET_VARIABLE = 'FILES_SECRET_ACCESS_KEY';
/** CloudNativePG's base backups: daily at 03:00 UTC (its cron has seconds). */
export const BASE_BACKUP_SCHEDULE = '0 0 3 * * *';

/** Where a kind of backup goes: `<bucket>/<prefix><part>`. */
export const backupPath = (spec: BackupSpec, part: string): string =>
  `${spec.bucket}/${spec.prefix ?? ''}${part}`;

/**
 * rclone's remote for an S3-compatible store, as environment variables
 * (`RCLONE_CONFIG_<REMOTE>_*`). Its secret key isn't here: the container
 * has it under another name, which the command exports (`rcloneSecrets`).
 */
export function rcloneRemote(
  remote: string,
  store: { endpoint: string; region?: string; accessKeyId: string },
): string[] {
  const prefix = `RCLONE_CONFIG_${remote.toUpperCase()}_`;
  return [
    `${prefix}TYPE=s3`,
    `${prefix}PROVIDER=Other`,
    `${prefix}ENDPOINT=${store.endpoint}`,
    `${prefix}ACCESS_KEY_ID=${store.accessKeyId}`,
    `${prefix}FORCE_PATH_STYLE=true`,
    ...(store.region ? [`${prefix}REGION=${store.region}`] : []),
  ];
}

/** Exports each remote's secret key under rclone's own name, in a shell. */
const rcloneSecrets = (remotes: Record<string, string>): string[] =>
  Object.entries(remotes).map(
    ([remote, variable]) =>
      `export RCLONE_CONFIG_${remote.toUpperCase()}_SECRET_ACCESS_KEY="$${variable}"`,
  );

/** rclone's copy of Loculus's bucket into the backup bucket's `files`. */
const filesSync = (backup: BackupSpec, filesBucket: string): string =>
  `rclone sync files:${filesBucket} backup:${backupPath(backup, 'files')} --fast-list --checksum`;

/**
 * Copies Loculus's bucket into the backup bucket's `files` (a shell
 * command): `sync`, so the copy follows deletions, which the backup
 * bucket's versioning keeps for the retention period (a restore reads the
 * files as they were at its moment, `--s3-version-at`).
 */
export function filesCopyCommand(
  backup: BackupSpec,
  filesBucket: string,
): string {
  return [
    ...rcloneSecrets({
      backup: BACKUP_SECRET_VARIABLE,
      files: FILES_SECRET_VARIABLE,
    }),
    filesSync(backup, filesBucket),
  ].join('\n');
}

/**
 * Docker: the loop beside Postgres taking a base backup of the whole
 * instance every `intervalHours` (one consistent moment for every
 * database), over Postgres's socket (a volume they share), which its
 * image's `pg_hba.conf` trusts for replication, so no other access is
 * opened. It writes into one staging directory, renamed for the time it
 * started (UTC) once complete, so the uploader never sees half of one; the
 * uploader moves finished ones to the bucket.
 */
export function baseBackupLoop(intervalHours: number): string {
  return [
    'mkdir -p /backups/postgres',
    'while true; do',
    '  name=$(date -u +%Y%m%dT%H%M%SZ)',
    '  if pg_basebackup -h /var/run/postgresql -U postgres -D /backups/staging -Ft -z -X stream -c fast; then',
    '    mv /backups/staging "/backups/postgres/$name"',
    '  else',
    '    echo "base backup $name failed" >&2',
    '    rm -rf /backups/staging',
    '  fi',
    `  sleep ${intervalHours * 3600}`,
    'done',
  ].join('\n');
}

/**
 * OpenBao's configuration on both targets: integrated storage (Raft, one
 * node) in `dataPath`, so a consistent snapshot can be taken while it runs
 * (../../../docs/backups.md, step 2).
 */
export function openbaoConfig(dataPath: string, apiAddr: string): string {
  return JSON.stringify({
    storage: { raft: { path: dataPath, node_id: 'openbao-0' } },
    listener: { tcp: { address: '0.0.0.0:8200', tls_disable: true } },
    api_addr: apiAddr,
    cluster_addr: 'http://127.0.0.1:8201',
    disable_mlock: true,
    ui: false,
  });
}

/**
 * Saves OpenBao's snapshot into `dir` (a shell command for OpenBao's own
 * image, with `BAO_ADDR` and `BAO_TOKEN` set), named for when it was taken
 * (UTC), written under a hidden name first so nothing copies half of one.
 */
export function openbaoSnapshotCommand(dir: string): string {
  return [
    `mkdir -p ${dir}`,
    'name=openbao-$(date -u +%Y%m%dT%H%M%SZ).snap',
    `bao operator raft snapshot save "${dir}/.$name"`,
    `mv "${dir}/.$name" "${dir}/$name"`,
  ].join(' && ');
}

/**
 * Kubernetes: signs in to OpenBao with the pod's service account as
 * `role`, so `BAO_TOKEN` is set for the commands after it.
 */
export const openbaoKubernetesLogin = (role: string): string =>
  `export BAO_TOKEN=$(bao write -field=token auth/kubernetes/login role=${role} jwt=@/var/run/secrets/kubernetes.io/serviceaccount/token)`;

/**
 * Moves OpenBao's snapshots from `dir` to the bucket's `openbao`, then
 * deletes those there older than the retention period (shell lines).
 */
function snapshotUpload(backup: BackupSpec, dir: string): string[] {
  const days = backup.retentionDays ?? BACKUP_RETENTION_DAYS;
  const target = `backup:${backupPath(backup, 'openbao')}`;
  return [
    `rclone move ${dir} ${target} --exclude '.*' || echo "moving OpenBao's snapshots failed" >&2`,
    `rclone delete ${target} --min-age ${days}d || echo "pruning OpenBao's snapshots failed" >&2`,
  ];
}

/**
 * Kubernetes: the hourly job's upload, once its OpenBao step saved a
 * snapshot into `dir` (a shell command for rclone's image).
 */
export function snapshotUploadCommand(backup: BackupSpec, dir: string): string {
  return [
    ...rcloneSecrets({ backup: BACKUP_SECRET_VARIABLE }),
    ...snapshotUpload(backup, dir),
  ].join('\n');
}

/**
 * Docker: the loop beside OpenBao saving a snapshot every hour into the
 * shared `/backups/openbao` (the uploader moves it to the bucket); a failed
 * one is reported and tried again the next hour.
 */
export function openbaoSnapshotLoop(): string {
  return [
    'while true; do',
    `  ${openbaoSnapshotCommand('/backups/openbao')} || echo "OpenBao's snapshot failed" >&2`,
    '  sleep 3600',
    'done',
  ].join('\n');
}

/**
 * Docker: the loop moving finished base backups to the bucket every hour,
 * then writing `latest.json` (the newest and when it was copied), deleting
 * those older than the retention period from the bucket, copying Loculus's
 * files and, with `openbao`, moving OpenBao's snapshots.
 */
export function uploadLoop(
  backup: BackupSpec,
  filesBucket?: string,
  openbao = false,
): string {
  const days = backup.retentionDays ?? BACKUP_RETENTION_DAYS;
  const postgres = `backup:${backupPath(backup, 'postgres')}`;
  return [
    ...rcloneSecrets({
      backup: BACKUP_SECRET_VARIABLE,
      ...(filesBucket ? { files: FILES_SECRET_VARIABLE } : {}),
    }),
    'while true; do',
    '  newest=$(ls -1 /backups/postgres 2>/dev/null | sort | tail -n 1)',
    `  if rclone move /backups/postgres ${postgres} --delete-empty-src-dirs; then`,
    `    [ -z "$newest" ] || printf '{"backup":"%s","copiedAt":"%s"}' "$newest" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" | rclone rcat ${postgres}/latest.json`,
    '  else',
    '    echo "moving base backups failed" >&2',
    '  fi',
    `  rclone delete ${postgres} --min-age ${days}d --exclude latest.json || echo "pruning base backups failed" >&2`,
    ...(filesBucket
      ? [
          `  ${filesSync(backup, filesBucket)} || echo "copying files failed" >&2`,
        ]
      : []),
    ...(openbao
      ? snapshotUpload(backup, '/backups/openbao').map((line) => `  ${line}`)
      : []),
    '  sleep 3600',
    'done',
  ].join('\n');
}

/**
 * The erasure ledger the platform offers (`PlatformOutputs.erasureLedger`):
 * with backups that name the ledger's key, once OpenBao is bootstrapped.
 */
export function erasureLedger(
  backup: BackupSpec | undefined,
  bootstrapped: boolean,
): PlatformOutputs['erasureLedger'] {
  if (!backup?.ledgerAccessKeyId || !bootstrapped) {
    return undefined;
  }
  return {
    endpoint: backup.endpoint,
    bucket: backup.bucket,
    region: backup.region ?? 'us-east-1',
    prefix: backup.prefix ?? '',
    accessKeyId: backup.ledgerAccessKeyId,
  };
}
