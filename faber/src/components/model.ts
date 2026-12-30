/**
 * The abstract model the components speak (CLAUDE.md, Components and
 * targets): what the platform gives every service, and a service's
 * environment. Only the targets' own sections name a provider.
 */

/** The targets a platform can be deployed with (`faber generate` asks). */
export const TARGETS = ['docker', 'kubernetes'] as const;
export type TargetName = (typeof TARGETS)[number];

/**
 * What the platform stack exports (one output, `platform`) and every
 * service program reads through a stack reference.
 */
export interface PlatformOutputs {
  /** The target the platform was deployed with; services follow it. */
  target: TargetName;
  /** The domain public hosts live under (`auth` → `auth.<domain>`). */
  domain: string;
  /** `https`, or `http` without TLS (a local deployment). */
  scheme: 'http' | 'https';
  /** Pistis's issuer, from its route: every service verifies tokens with it. */
  pistisIssuer: string;
  /** The OpenTelemetry Collector's OTLP endpoint; none: no telemetry. */
  otlpEndpoint?: string;
  /**
   * The shared OPA's URL; none until OpenBao is bootstrapped (its client
   * secret) and the routes have TLS (its token URL must be https).
   */
  opaUrl?: string;
  /**
   * The S3-compatible storage (Proposal: RustFS, open question 3): its
   * address inside the deployment and the public one signed URLs use; none
   * until OpenBao is bootstrapped (its keys).
   */
  storage?: { endpoint: string; publicEndpoint: string };
  /**
   * The rooms' media server (Proposal: LiveKit, for Synaxis's rooms and
   * Echo): its public address (`wss://rooms.<domain>`), which browsers,
   * Synaxis and Echo all use; none until OpenBao is bootstrapped (its key).
   */
  rooms?: { url: string };
  /**
   * The erasure ledger (../../../docs/backups.md, Deletions): the backup
   * bucket and the ledger's own key, for the services that erase (Pistis,
   * Polis); none without backups, their `ledgerAccessKeyId`, or OpenBao
   * bootstrapped (its secret).
   */
  erasureLedger?: {
    endpoint: string;
    bucket: string;
    region: string;
    prefix: string;
    accessKeyId: string;
  };
  /** OpenBao's address inside the deployment. */
  openbaoAddr: string;
  /** Whether a person bootstrapped OpenBao (BOOTSTRAP.md): secrets can be read. */
  openbaoBootstrapped: boolean;
  /** Postgres's and RabbitMQ's host names inside the deployment. */
  postgresHost: string;
  rabbitmqHost: string;
  /** What the Docker target needs. */
  docker?: DockerPlatform;
  /** What the Kubernetes target needs. */
  kubernetes?: KubernetesPlatform;
}

export interface DockerPlatform {
  /** The network every container joins. */
  network: string;
  /** Postgres's and RabbitMQ's administrators, for creating each service's role and user. */
  postgresAdminPassword: string;
  rabbitmqAdminPassword: string;
  /** OpenBao's address where Pulumi runs, for reading services' secrets. */
  openbaoExternalAddr: string;
  /** Whether the reverse proxy (Traefik) asks Let's Encrypt for certificates. */
  tls: boolean;
}

export interface KubernetesPlatform {
  namespace: string;
  postgresCluster: string;
  rabbitmqCluster: string;
  ingressClass: string;
  /** cert-manager's ClusterIssuer for routes' certificates; none: no TLS. */
  tlsIssuer?: string;
  /** External Secrets' ClusterSecretStore on OpenBao. */
  secretStore: string;
}

/** A key of a secret the deployment holds (never its value). */
export interface SecretKey {
  secret: string;
  key: string;
}

/**
 * One environment variable of a service, in the order they're given:
 * a plain value, a secret's key, or a template whose `{key}` placeholders
 * are that secret's keys (a URL with a password in it).
 */
export type EnvVar =
  | { name: string; value: string }
  | { name: string; from: SecretKey }
  | { name: string; template: string; secret: string };

/** What a service's containers run with. */
export interface WorkloadSpec {
  service: string;
  /** A NestJS service runs the entrypoint's `start` or `migrate`; an app its image's own command. */
  kind: 'nest-service' | 'next-app' | 'python-app';
  /** The image, with its registry and tag. */
  image: string;
  port: number;
  replicas: { min: number; max: number };
  resources: { cpu: string; memory: string };
  env: EnvVar[];
}

/** A service's public route. */
export interface RouteSpec {
  service: string;
  port: number;
  host: string;
  path: string;
}

/**
 * The platform's S3-compatible storage (Proposal: RustFS, open question 3),
 * from Loculus's descriptor: its public host, the access key's id, and
 * where its secret is in OpenBao (the same path Loculus reads).
 */
/**
 * The platform's media server for rooms (Proposal: LiveKit), from Synaxis's
 * descriptor: its public host, its API key, where the key's secret is in
 * OpenBao, and where its webhooks go.
 */
export interface RoomsSpec {
  /** Its public host (`rooms`): browsers' signalling, over the ingress. */
  host: string;
  /** The API key's name, from Synaxis's `config.LIVEKIT_API_KEY`. */
  apiKey: string;
  /** Where its secret is in OpenBao (the path Synaxis reads). */
  secretPath: string;
  /** Who gets LiveKit's webhooks (Synaxis: attendance, recordings). */
  webhook: { service: string; port: number; path: string };
}

export interface StorageSpec {
  host: string;
  /** Loculus's bucket (its `S3_BUCKET`), which the backups copy. */
  bucket: string;
  accessKeyId: string;
  secretPath: string;
}

/**
 * Where the platform's backups go (`aether:backup`, ../../../docs/backups.md):
 * an S3-compatible bucket off the platform, versioned. Its secret key is in
 * OpenBao (`BACKUP_SECRET_PATH`), never here.
 */
export interface BackupSpec {
  /** The S3 API's address, e.g. `https://s3.eu-central-1.amazonaws.com`. */
  endpoint: string;
  bucket: string;
  region?: string;
  accessKeyId: string;
  /** Inside the bucket, e.g. `prod/` (none: its root). */
  prefix?: string;
  /** How long backups are kept (35). */
  retentionDays?: number;
  /** Docker: hours between Postgres's base backups (6). */
  intervalHours?: number;
  /**
   * The erasure ledger's own key (Proposal, ../../../docs/backups.md,
   * Deletions): allowed only to write under `<prefix>erasures/`, its secret
   * at `platform/backups/ledger-secret-access-key`. None: no ledger.
   */
  ledgerAccessKeyId?: string;
}

/** The backup bucket's secret key in OpenBao. */
export const BACKUP_SECRET_PATH = 'platform/backups/secret-access-key';

/** The erasure ledger's secret key in OpenBao (`BackupSpec.ledgerAccessKeyId`'s). */
export const ERASURE_LEDGER_SECRET_PATH =
  'platform/backups/ledger-secret-access-key';

/**
 * Docker: the OpenBao token that takes OpenBao's snapshots (its policy
 * reads only `sys/storage/raft/snapshot`), which Pulumi reads from here.
 */
export const OPENBAO_SNAPSHOT_TOKEN_PATH = 'platform/backups/openbao-token';

/** The policy, and on Kubernetes the role and service account, of OpenBao's snapshots. */
export const OPENBAO_SNAPSHOT_IDENTITY = 'openbao-snapshot';
