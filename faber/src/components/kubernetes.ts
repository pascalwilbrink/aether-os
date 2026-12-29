import * as k8s from '@pulumi/kubernetes';
import * as pulumi from '@pulumi/pulumi';
import * as random from '@pulumi/random';

import { NotDeployableError } from './environment.js';
import { appUrl, OPA_CLIENT } from './clients.js';
import { BACKUP_SECRET_PATH, OPENBAO_SNAPSHOT_IDENTITY } from './model.js';
import type {
  BackupSpec,
  EnvVar,
  KubernetesPlatform,
  PlatformOutputs,
  RoomsSpec,
  RouteSpec,
  StorageSpec,
  WorkloadSpec,
} from './model.js';
import {
  BACKUP_RETENTION_DAYS,
  BACKUP_SECRET_VARIABLE,
  BASE_BACKUP_SCHEDULE,
  backupPath,
  erasureLedger,
  busPermissions,
  FILES_SECRET_VARIABLE,
  filesCopyCommand,
  fillTemplate,
  rcloneRemote,
  LIVEKIT_KEYS_VARIABLE,
  LIVEKIT_PORT,
  LIVEKIT_RTC_TCP_PORT,
  LIVEKIT_RTC_UDP_PORT,
  livekitConfig,
  OPA_PORT,
  openbaoConfig,
  openbaoKubernetesLogin,
  openbaoSnapshotCommand,
  snapshotUploadCommand,
  OPA_SECRET_VARIABLE,
  opaArgs,
  opaConfig,
  placeholders,
  RUSTFS_ACCESS_VARIABLE,
  RUSTFS_PORT,
  RUSTFS_SECRET_VARIABLE,
  routeUrl,
  type ServiceTarget,
  shortHash,
} from './target.js';

/**
 * What the Kubernetes platform installs, pinned (Proposal). Chosen from
 * the projects' releases without fetching them from here: check each
 * before the first deployment, and override in the stack's config.
 */
export const KUBERNETES_VERSIONS = {
  certManagerChart: 'v1.16.2',
  cloudnativePgChart: '0.23.0',
  externalSecretsChart: '0.12.1',
  rabbitmqClusterOperator: 'v2.12.0',
  rabbitmqTopologyOperator: 'v1.16.0',
  openbaoImage: 'openbao/openbao:2.2.0',
  opaImage: 'openpolicyagent/opa:1.4.2',
  rustfsImage: 'rustfs/rustfs:1.0.5',
  livekitImage: 'livekit/livekit-server:v1.9.4',
  postgresImage: 'ghcr.io/cloudnative-pg/postgresql:17.5',
  rcloneImage: 'rclone/rclone:1.69.1',
};

const LABEL = 'app.kubernetes.io/name';
const PART_OF = { 'app.kubernetes.io/part-of': 'aether-os' };

/** The secret the platform makes for a database's role. */
const databaseSecret = (database: string) => `${database}-db`;

/**
 * A service on Kubernetes: a Deployment, Service, HorizontalPodAutoscaler,
 * PodDisruptionBudget and NetworkPolicy; a Job for migrations; a
 * CloudNativePG `Database` (its role is the platform's); a RabbitMQ `User`
 * and `Permission` (the topology operator); a NestJS service's own
 * `ServiceAccount`, which signs in to OpenBao (Kubernetes auth, its role
 * named after it) to load its secrets; an app's `ExternalSecret` from
 * OpenBao; an `Ingress` with cert-manager's certificate.
 */
export class KubernetesServiceTarget implements ServiceTarget {
  private readonly k: KubernetesPlatform;
  private readonly namespace: string;
  /** Services given their own service account (`openbaoIdentity`). */
  private readonly accounts = new Set<string>();

  constructor(
    private readonly platform: PlatformOutputs,
    private readonly parent: pulumi.Resource,
  ) {
    if (!platform.kubernetes) {
      throw new Error(
        'The platform was deployed without the Kubernetes target',
      );
    }
    this.k = platform.kubernetes;
    this.namespace = this.k.namespace;
  }

  private custom(
    name: string,
    apiVersion: string,
    kind: string,
    spec: Record<string, unknown>,
    dependsOn: pulumi.Resource[] = [],
  ): k8s.apiextensions.CustomResource {
    return new k8s.apiextensions.CustomResource(
      name,
      {
        apiVersion,
        kind,
        metadata: { name, namespace: this.namespace, labels: PART_OF },
        spec,
      },
      { parent: this.parent, dependsOn },
    );
  }

  database(service: string, database: string): string {
    this.custom(`${service}-database`, 'postgresql.cnpg.io/v1', 'Database', {
      name: database,
      owner: database,
      cluster: { name: this.k.postgresCluster },
      ensure: 'present',
    });
    return databaseSecret(database);
  }

  busAccount(service: string): string {
    const name = `${service}-bus`;
    const password = new random.RandomPassword(
      name,
      { length: 32, special: false },
      { parent: this.parent },
    );
    const secret = new k8s.core.v1.Secret(
      name,
      {
        metadata: { name, namespace: this.namespace, labels: PART_OF },
        type: 'Opaque',
        stringData: { username: service, password: password.result },
      },
      { parent: this.parent },
    );
    const cluster = { name: this.k.rabbitmqCluster };
    const user = this.custom(
      `${service}-bus-user`,
      'rabbitmq.com/v1beta1',
      'User',
      { rabbitmqClusterReference: cluster, importCredentialsSecret: { name } },
      [secret],
    );
    this.custom(
      `${service}-bus-permission`,
      'rabbitmq.com/v1beta1',
      'Permission',
      {
        rabbitmqClusterReference: cluster,
        vhost: '/',
        user: service,
        permissions: busPermissions(service),
      },
      [user],
    );
    return name;
  }

  secrets(service: string, paths: Record<string, string>): string {
    if (!this.platform.openbaoBootstrapped) {
      throw new NotDeployableError(
        `${service} needs secrets from OpenBao (${Object.values(paths).join(', ')}): bootstrap OpenBao first (deploy/platform/BOOTSTRAP.md)`,
      );
    }
    const name = `${service}-secrets`;
    externalSecret(name, this.namespace, this.k.secretStore, paths, {
      parent: this.parent,
    });
    return name;
  }

  /**
   * Its own service account, which OpenBao's Kubernetes auth knows as the
   * role named after the service (BOOTSTRAP.md, step 4); only its
   * workload's pods mount its token.
   */
  openbaoIdentity(service: string): EnvVar[] {
    new k8s.core.v1.ServiceAccount(
      service,
      {
        metadata: {
          name: service,
          namespace: this.namespace,
          labels: { [LABEL]: service, ...PART_OF },
        },
        automountServiceAccountToken: false,
      },
      { parent: this.parent },
    );
    this.accounts.add(service);
    return [{ name: 'OPENBAO_ROLE', value: service }];
  }

  serviceUrl(service: string): string {
    return `http://${service}.${this.namespace}.svc.cluster.local`;
  }

  route(route: RouteSpec): string {
    const host = `${route.host}.${this.platform.domain}`;
    new k8s.networking.v1.Ingress(
      route.service,
      {
        metadata: {
          name: route.service,
          namespace: this.namespace,
          labels: { [LABEL]: route.service, ...PART_OF },
          annotations: this.k.tlsIssuer
            ? { 'cert-manager.io/cluster-issuer': this.k.tlsIssuer }
            : {},
        },
        spec: {
          ingressClassName: this.k.ingressClass,
          tls: this.k.tlsIssuer
            ? [{ hosts: [host], secretName: `${route.service}-tls` }]
            : undefined,
          rules: [
            {
              host,
              http: {
                paths: [
                  {
                    path: route.path,
                    pathType: 'Prefix',
                    backend: {
                      service: { name: route.service, port: { name: 'http' } },
                    },
                  },
                ],
              },
            },
          ],
        },
      },
      { parent: this.parent },
    );
    return routeUrl(this.platform.scheme, this.platform.domain, route);
  }

  migrationJob(spec: WorkloadSpec): pulumi.Resource {
    // A Job can't change: a new one per image, waited for by Pulumi.
    const name = `${spec.service}-migrate-${shortHash(spec.image)}`;
    return new k8s.batch.v1.Job(
      name,
      {
        metadata: {
          name,
          namespace: this.namespace,
          labels: { [LABEL]: spec.service, ...PART_OF },
        },
        spec: {
          backoffLimit: 2,
          ttlSecondsAfterFinished: 86400,
          template: {
            metadata: { labels: { [LABEL]: `${spec.service}-migrate` } },
            spec: {
              ...podSecurity(),
              restartPolicy: 'Never',
              containers: [container(spec, 'migrate')],
              volumes: [{ name: 'tmp', emptyDir: {} }],
            },
          },
        },
      },
      { parent: this.parent },
    );
  }

  workload(
    spec: WorkloadSpec,
    options: { public: boolean; after: pulumi.Resource[] },
  ): void {
    const { service } = spec;
    const labels = { [LABEL]: service };
    const metadata = {
      name: service,
      namespace: this.namespace,
      labels: { ...labels, ...PART_OF },
    };
    const scales = spec.replicas.max > spec.replicas.min;
    const opts = { parent: this.parent };

    new k8s.apps.v1.Deployment(
      service,
      {
        metadata,
        spec: {
          // The autoscaler owns the count when there's one.
          replicas: scales ? undefined : spec.replicas.min,
          selector: { matchLabels: labels },
          strategy: {
            type: 'RollingUpdate',
            rollingUpdate: { maxUnavailable: 0, maxSurge: 1 },
          },
          template: {
            metadata: { labels },
            spec: {
              ...podSecurity(),
              ...(this.accounts.has(service)
                ? {
                    serviceAccountName: service,
                    automountServiceAccountToken: true,
                  }
                : {}),
              containers: [container(spec, 'start')],
              volumes: [{ name: 'tmp', emptyDir: {} }],
            },
          },
        },
      },
      { ...opts, dependsOn: options.after },
    );
    new k8s.core.v1.Service(
      service,
      {
        metadata,
        spec: {
          selector: labels,
          ports: [{ name: 'http', port: 80, targetPort: 'http' }],
        },
      },
      opts,
    );
    if (scales) {
      new k8s.autoscaling.v2.HorizontalPodAutoscaler(
        service,
        {
          metadata,
          spec: {
            scaleTargetRef: {
              apiVersion: 'apps/v1',
              kind: 'Deployment',
              name: service,
            },
            minReplicas: spec.replicas.min,
            maxReplicas: spec.replicas.max,
            metrics: [
              {
                type: 'Resource',
                resource: {
                  name: 'cpu',
                  target: { type: 'Utilization', averageUtilization: 75 },
                },
              },
            ],
          },
        },
        opts,
      );
    }
    if (spec.replicas.min > 1) {
      new k8s.policy.v1.PodDisruptionBudget(
        service,
        {
          metadata,
          spec: { minAvailable: 1, selector: { matchLabels: labels } },
        },
        opts,
      );
    }
    // Callers in the namespace; the ingress controller too when routed.
    new k8s.networking.v1.NetworkPolicy(
      service,
      {
        metadata,
        spec: {
          podSelector: { matchLabels: labels },
          policyTypes: ['Ingress'],
          ingress: [
            {
              from: [
                { podSelector: {} },
                ...(options.public ? [{ namespaceSelector: {} }] : []),
              ],
              ports: [{ port: 'http' }],
            },
          ],
        },
      },
      opts,
    );
  }
}

/** Non-root, no privileges, the runtime's seccomp profile. */
function podSecurity() {
  return {
    automountServiceAccountToken: false,
    securityContext: {
      runAsNonRoot: true,
      runAsUser: 1000,
      runAsGroup: 1000,
      seccompProfile: { type: 'RuntimeDefault' },
    },
  };
}

/** The service's container, running the entrypoint's `start` or `migrate`. */
function container(spec: WorkloadSpec, command: 'start' | 'migrate') {
  const probe = (path: string) => ({
    httpGet: { path, port: 'http' },
    periodSeconds: 10,
    timeoutSeconds: 5,
  });
  return {
    name: command === 'start' ? spec.service : 'migrate',
    image: spec.image,
    // An app runs its image's own command.
    args: spec.kind === 'nest-service' ? [command] : undefined,
    env: kubernetesEnv(spec.env),
    resources: {
      requests: { cpu: spec.resources.cpu, memory: spec.resources.memory },
      limits: { memory: spec.resources.memory },
    },
    securityContext: {
      allowPrivilegeEscalation: false,
      readOnlyRootFilesystem: true,
      capabilities: { drop: ['ALL'] },
    },
    volumeMounts: [{ name: 'tmp', mountPath: '/tmp' }],
    ...(command === 'start'
      ? {
          ports: [{ name: 'http', containerPort: spec.port }],
          startupProbe: { ...probe('/health/live'), failureThreshold: 30 },
          livenessProbe: probe('/health/live'),
          readinessProbe: probe('/health'),
        }
      : {}),
  };
}

/**
 * A Secret External Secrets fills from OpenBao (`secret/`, each path's
 * `value`), refreshed hourly: running pods keep what they started with
 * (open question 11).
 */
/** The ClusterSecretStore the platform reads OpenBao through. */
const secretStoreName = 'openbao';

/** The secrets holding the backup bucket's credentials. */
const BACKUP_KEYS_SECRET = 'aether-backup';
const BACKUP_ID_SECRET = 'aether-backup-id';

/**
 * The backup bucket's credentials as CloudNativePG and the copy read them:
 * its secret key from OpenBao (an ExternalSecret), its key id and region
 * in a plain Secret (not secrets, but CloudNativePG reads them from one).
 */
function backupSecrets(
  namespace: string,
  spec: BackupSpec,
  store: string,
  opts: pulumi.CustomResourceOptions,
): {
  secrets: { id: string; keys: string };
  resources: pulumi.Resource[];
} {
  return {
    secrets: { id: BACKUP_ID_SECRET, keys: BACKUP_KEYS_SECRET },
    resources: [
      externalSecret(
        BACKUP_KEYS_SECRET,
        namespace,
        store,
        { [BACKUP_SECRET_VARIABLE]: BACKUP_SECRET_PATH },
        opts,
      ),
      new k8s.core.v1.Secret(
        BACKUP_ID_SECRET,
        {
          metadata: { name: BACKUP_ID_SECRET, namespace, labels: PART_OF },
          stringData: {
            ACCESS_KEY_ID: spec.accessKeyId,
            ...(spec.region ? { REGION: spec.region } : {}),
          },
        },
        opts,
      ),
    ],
  };
}

/**
 * The Cluster's Barman backups (../../../docs/backups.md): WAL archived to
 * the bucket at least every 5 minutes, base backups kept for the retention
 * period, so a recovery can reach any moment within it.
 */
export function postgresBackup(
  spec: BackupSpec,
  secrets: { id: string; keys: string },
): Record<string, unknown> {
  return {
    postgresql: { parameters: { archive_timeout: '5min' } },
    backup: {
      retentionPolicy: `${spec.retentionDays ?? BACKUP_RETENTION_DAYS}d`,
      barmanObjectStore: {
        destinationPath: `s3://${backupPath(spec, 'postgres')}`,
        endpointURL: spec.endpoint,
        s3Credentials: {
          accessKeyId: { name: secrets.id, key: 'ACCESS_KEY_ID' },
          secretAccessKey: { name: secrets.keys, key: BACKUP_SECRET_VARIABLE },
          ...(spec.region
            ? { region: { name: secrets.id, key: 'REGION' } }
            : {}),
        },
        wal: { compression: 'gzip' },
        data: { compression: 'gzip' },
      },
    },
  };
}

/**
 * The hourly copy of Loculus's bucket into the backup bucket
 * (`filesCopyCommand`), a CronJob that never runs twice at once.
 */
function filesBackup(
  namespace: string,
  image: string,
  backup: BackupSpec,
  storage: StorageSpec,
  storageEndpoint: string,
  opts: pulumi.CustomResourceOptions,
): void {
  const name = 'files-backup';
  new k8s.batch.v1.CronJob(
    name,
    {
      metadata: { name, namespace, labels: { [LABEL]: name, ...PART_OF } },
      spec: {
        schedule: '17 * * * *',
        concurrencyPolicy: 'Forbid',
        successfulJobsHistoryLimit: 1,
        failedJobsHistoryLimit: 3,
        jobTemplate: {
          spec: {
            backoffLimit: 2,
            template: {
              metadata: { labels: { [LABEL]: name } },
              spec: {
                restartPolicy: 'OnFailure',
                automountServiceAccountToken: false,
                securityContext: {
                  runAsNonRoot: true,
                  runAsUser: 65534,
                  seccompProfile: { type: 'RuntimeDefault' },
                },
                containers: [
                  {
                    name,
                    image,
                    command: ['/bin/sh', '-c'],
                    args: [filesCopyCommand(backup, storage.bucket)],
                    env: [
                      ...plainEnv(rcloneRemote('backup', backup)),
                      ...plainEnv(
                        rcloneRemote('files', {
                          endpoint: storageEndpoint,
                          accessKeyId: storage.accessKeyId,
                        }),
                      ),
                      // rclone's cache and configuration, on the read-only filesystem.
                      { name: 'HOME', value: '/tmp' },
                      {
                        name: BACKUP_SECRET_VARIABLE,
                        valueFrom: {
                          secretKeyRef: {
                            name: BACKUP_KEYS_SECRET,
                            key: BACKUP_SECRET_VARIABLE,
                          },
                        },
                      },
                      {
                        name: FILES_SECRET_VARIABLE,
                        valueFrom: {
                          secretKeyRef: {
                            name: 'rustfs-secrets',
                            key: RUSTFS_SECRET_VARIABLE,
                          },
                        },
                      },
                    ],
                    securityContext: {
                      allowPrivilegeEscalation: false,
                      readOnlyRootFilesystem: true,
                      capabilities: { drop: ['ALL'] },
                    },
                    volumeMounts: [{ name: 'tmp', mountPath: '/tmp' }],
                  },
                ],
                volumes: [{ name: 'tmp', emptyDir: {} }],
              },
            },
          },
        },
      },
    },
    opts,
  );
}

/**
 * OpenBao's hourly snapshot (../../../docs/backups.md, step 2): a CronJob
 * whose first container signs in with its own service account (the role
 * BOOTSTRAP.md makes, allowed only the snapshot) and saves it into a
 * shared directory, and whose second moves it to the bucket.
 */
function openbaoSnapshots(
  namespace: string,
  images: { openbao: string; rclone: string },
  backup: BackupSpec,
  openbaoAddr: string,
  opts: pulumi.CustomResourceOptions,
): void {
  const name = OPENBAO_SNAPSHOT_IDENTITY;
  const metadata = { name, namespace, labels: { [LABEL]: name, ...PART_OF } };
  const account = new k8s.core.v1.ServiceAccount(name, { metadata }, opts);
  const hardened = {
    allowPrivilegeEscalation: false,
    readOnlyRootFilesystem: true,
    capabilities: { drop: ['ALL'] },
  };
  const dir = '/snapshots';
  const mounts = [
    { name: 'snapshots', mountPath: dir },
    { name: 'tmp', mountPath: '/tmp' },
  ];
  new k8s.batch.v1.CronJob(
    name,
    {
      metadata,
      spec: {
        schedule: '43 * * * *',
        concurrencyPolicy: 'Forbid',
        successfulJobsHistoryLimit: 1,
        failedJobsHistoryLimit: 3,
        jobTemplate: {
          spec: {
            backoffLimit: 2,
            template: {
              metadata: { labels: { [LABEL]: name } },
              spec: {
                restartPolicy: 'OnFailure',
                serviceAccountName: name,
                securityContext: {
                  runAsNonRoot: true,
                  runAsUser: 65534,
                  seccompProfile: { type: 'RuntimeDefault' },
                },
                initContainers: [
                  {
                    name: 'snapshot',
                    image: images.openbao,
                    command: ['/bin/sh', '-c'],
                    args: [
                      [
                        openbaoKubernetesLogin(name),
                        openbaoSnapshotCommand(dir),
                      ].join(' && '),
                    ],
                    env: [
                      { name: 'BAO_ADDR', value: openbaoAddr },
                      { name: 'HOME', value: '/tmp' },
                    ],
                    securityContext: hardened,
                    volumeMounts: mounts,
                  },
                ],
                containers: [
                  {
                    name: 'upload',
                    image: images.rclone,
                    command: ['/bin/sh', '-c'],
                    args: [snapshotUploadCommand(backup, dir)],
                    env: [
                      ...plainEnv(rcloneRemote('backup', backup)),
                      { name: 'HOME', value: '/tmp' },
                      {
                        name: BACKUP_SECRET_VARIABLE,
                        valueFrom: {
                          secretKeyRef: {
                            name: BACKUP_KEYS_SECRET,
                            key: BACKUP_SECRET_VARIABLE,
                          },
                        },
                      },
                    ],
                    securityContext: hardened,
                    volumeMounts: mounts,
                  },
                ],
                volumes: [
                  { name: 'snapshots', emptyDir: {} },
                  { name: 'tmp', emptyDir: {} },
                ],
              },
            },
          },
        },
      },
    },
    { ...opts, dependsOn: [account] },
  );
}

/** `NAME=value` pairs as a container's environment. */
const plainEnv = (pairs: string[]) =>
  pairs.map((pair) => {
    const at = pair.indexOf('=');
    return { name: pair.slice(0, at), value: pair.slice(at + 1) };
  });

function externalSecret(
  name: string,
  namespace: string,
  store: string,
  paths: Record<string, string>,
  opts: pulumi.CustomResourceOptions,
): k8s.apiextensions.CustomResource {
  return new k8s.apiextensions.CustomResource(
    name,
    {
      apiVersion: 'external-secrets.io/v1beta1',
      kind: 'ExternalSecret',
      metadata: { name, namespace, labels: PART_OF },
      spec: {
        refreshInterval: '1h',
        secretStoreRef: { kind: 'ClusterSecretStore', name: store },
        target: { name, creationPolicy: 'Owner' },
        data: Object.entries(paths).map(([key, path]) => ({
          secretKey: key,
          remoteRef: { key: path, property: 'value' },
        })),
      },
    },
    opts,
  );
}

/**
 * The environment as Kubernetes has it: a template's placeholders become
 * variables from its secret, referred to as `$(NAME)` (Kubernetes expands
 * variables defined before).
 */
export function kubernetesEnv(env: EnvVar[]): k8s.types.input.core.v1.EnvVar[] {
  const out: k8s.types.input.core.v1.EnvVar[] = [];
  for (const variable of env) {
    if ('value' in variable) {
      out.push({ name: variable.name, value: variable.value });
    } else if ('from' in variable) {
      out.push({
        name: variable.name,
        valueFrom: {
          secretKeyRef: { name: variable.from.secret, key: variable.from.key },
        },
      });
    } else {
      const part = (key: string) =>
        `FABER_${variable.name}_${key.toUpperCase()}`;
      for (const key of placeholders(variable.template)) {
        out.push({
          name: part(key),
          valueFrom: { secretKeyRef: { name: variable.secret, key } },
        });
      }
      out.push({
        name: variable.name,
        value: fillTemplate(variable.template, (key) => `$(${part(key)})`),
      });
    }
  }
  return out;
}

export interface KubernetesPlatformArgs {
  domain: string;
  /** Pistis's public host (its descriptor's route). */
  pistisHost: string;
  /** Every described service's database: a role each. */
  databases: string[];
  namespace?: string;
  ingressClass?: string;
  tlsIssuer?: string;
  otlpEndpoint?: string;
  openbaoBootstrapped?: boolean;
  /** Install the operators with their Helm charts and manifests; false: the cluster has them. */
  installOperators?: boolean;
  postgres?: { instances?: number; storage?: string; image?: string };
  rabbitmq?: { replicas?: number };
  openbao?: { storage?: string };
  /** Themis's port: with it (and TLS, once OpenBao is bootstrapped), the shared OPA. */
  themisPort?: number;
  opa?: { replicas?: number };
  /** The storage for Loculus (RustFS), once OpenBao is bootstrapped. */
  storage?: StorageSpec;
  storageSize?: string;
  /** The media server for Synaxis's rooms (LiveKit), once OpenBao is bootstrapped. */
  rooms?: RoomsSpec;
  /** Where backups go (../../../docs/backups.md), once OpenBao is bootstrapped. */
  backup?: BackupSpec;
  versions?: Partial<typeof KUBERNETES_VERSIONS>;
}

/**
 * The shared platform on Kubernetes (`deploy/platform`): a namespace; the
 * operators (cert-manager, CloudNativePG, External Secrets with their Helm
 * charts, the RabbitMQ cluster and topology operators from their
 * manifests) unless the cluster has them; one Postgres cluster with a role
 * per database, one RabbitMQ cluster, OpenBao (plain resources), and, once
 * OpenBao is bootstrapped, the secret store services read from, the shared
 * OPA (with TLS: its token URL must be https) and RustFS for Loculus.
 */
export class KubernetesPlatformComponent extends pulumi.ComponentResource {
  readonly outputs: PlatformOutputs;

  constructor(
    name: string,
    args: KubernetesPlatformArgs,
    opts?: pulumi.ComponentResourceOptions,
  ) {
    super('aether-os:faber:KubernetesPlatform', name, {}, opts);
    const versions = { ...KUBERNETES_VERSIONS, ...args.versions };
    const namespace = args.namespace ?? 'aether';
    const parent = { parent: this };
    const scheme = args.tlsIssuer ? 'https' : 'http';

    const ns = new k8s.core.v1.Namespace(
      namespace,
      { metadata: { name: namespace, labels: PART_OF } },
      parent,
    );
    const inNs = { ...parent, dependsOn: [ns] };

    const operators: Record<string, pulumi.Resource> = {};
    if (args.installOperators ?? true) {
      const chart = (
        release: string,
        repo: string,
        chartName: string,
        version: string,
        values: Record<string, unknown> = {},
        dependsOn: pulumi.Resource[] = [],
      ) =>
        new k8s.helm.v3.Release(
          release,
          {
            name: release,
            chart: chartName,
            version,
            namespace: release,
            createNamespace: true,
            repositoryOpts: { repo },
            values,
          },
          { ...parent, dependsOn },
        );
      operators.certManager = chart(
        'cert-manager',
        'https://charts.jetstack.io',
        'cert-manager',
        versions.certManagerChart,
        { crds: { enabled: true } },
      );
      operators.cnpg = chart(
        'cnpg-system',
        'https://cloudnative-pg.github.io/charts',
        'cloudnative-pg',
        versions.cloudnativePgChart,
      );
      operators.externalSecrets = chart(
        'external-secrets',
        'https://charts.external-secrets.io',
        'external-secrets',
        versions.externalSecretsChart,
        { installCRDs: true },
      );
      operators.rabbitmq = new k8s.yaml.v2.ConfigFile(
        'rabbitmq-cluster-operator',
        {
          file: `https://github.com/rabbitmq/cluster-operator/releases/download/${versions.rabbitmqClusterOperator}/cluster-operator.yml`,
        },
        parent,
      );
      operators.rabbitmqTopology = new k8s.yaml.v2.ConfigFile(
        'rabbitmq-topology-operator',
        {
          file: `https://github.com/rabbitmq/messaging-topology-operator/releases/download/${versions.rabbitmqTopologyOperator}/messaging-topology-operator-with-certmanager.yaml`,
        },
        { ...parent, dependsOn: [operators.certManager, operators.rabbitmq] },
      );
    }
    const after = (...names: string[]) => ({
      ...inNs,
      dependsOn: [ns, ...names.flatMap((n) => operators[n] ?? [])],
    });

    // A role per database, its password in a secret the service reads.
    const roleSecrets = [...args.databases].sort().map((database) => {
      const password = new random.RandomPassword(
        `${database}-db`,
        { length: 32, special: false },
        parent,
      );
      return new k8s.core.v1.Secret(
        `${database}-db`,
        {
          metadata: {
            name: databaseSecret(database),
            namespace,
            labels: { ...PART_OF, 'cnpg.io/reload': 'true' },
          },
          type: 'kubernetes.io/basic-auth',
          stringData: { username: database, password: password.result },
        },
        inNs,
      );
    });
    const postgresCluster = 'aether-postgres';
    const backup =
      args.backup && args.openbaoBootstrapped
        ? backupSecrets(namespace, args.backup, secretStoreName, {
            ...inNs,
            dependsOn: after('externalSecrets').dependsOn,
          })
        : undefined;
    const cluster = new k8s.apiextensions.CustomResource(
      postgresCluster,
      {
        apiVersion: 'postgresql.cnpg.io/v1',
        kind: 'Cluster',
        metadata: { name: postgresCluster, namespace, labels: PART_OF },
        spec: {
          instances: args.postgres?.instances ?? 1,
          imageName: args.postgres?.image ?? versions.postgresImage,
          storage: { size: args.postgres?.storage ?? '10Gi' },
          managed: {
            roles: [...args.databases].sort().map((database) => ({
              name: database,
              login: true,
              ensure: 'present',
              passwordSecret: { name: databaseSecret(database) },
            })),
          },
          ...(args.backup && backup
            ? postgresBackup(args.backup, backup.secrets)
            : {}),
        },
      },
      {
        ...inNs,
        dependsOn: [
          ...after('cnpg').dependsOn,
          ...roleSecrets,
          ...(backup?.resources ?? []),
        ],
      },
    );
    if (backup) {
      // A base backup daily (and one at once), the WAL in between.
      new k8s.apiextensions.CustomResource(
        `${postgresCluster}-daily`,
        {
          apiVersion: 'postgresql.cnpg.io/v1',
          kind: 'ScheduledBackup',
          metadata: {
            name: `${postgresCluster}-daily`,
            namespace,
            labels: PART_OF,
          },
          spec: {
            schedule: BASE_BACKUP_SCHEDULE,
            immediate: true,
            backupOwnerReference: 'self',
            method: 'barmanObjectStore',
            cluster: { name: postgresCluster },
          },
        },
        { ...inNs, dependsOn: [cluster] },
      );
    }

    const rabbitmqCluster = 'aether-rabbitmq';
    new k8s.apiextensions.CustomResource(
      rabbitmqCluster,
      {
        apiVersion: 'rabbitmq.com/v1beta1',
        kind: 'RabbitmqCluster',
        metadata: { name: rabbitmqCluster, namespace, labels: PART_OF },
        spec: { replicas: args.rabbitmq?.replicas ?? 1 },
      },
      after('rabbitmq'),
    );

    const openbaoAddr = openbao(
      namespace,
      versions.openbaoImage,
      args.openbao?.storage ?? '10Gi',
      inNs,
    );

    const secretStore = secretStoreName;
    if (args.openbaoBootstrapped) {
      new k8s.apiextensions.CustomResource(
        'openbao-secret-store',
        {
          apiVersion: 'external-secrets.io/v1beta1',
          kind: 'ClusterSecretStore',
          metadata: { name: secretStore, labels: PART_OF },
          spec: {
            provider: {
              vault: {
                server: openbaoAddr,
                path: 'secret',
                version: 'v2',
                auth: {
                  kubernetes: {
                    mountPath: 'kubernetes',
                    role: 'external-secrets',
                    serviceAccountRef: {
                      name: 'external-secrets',
                      namespace: 'external-secrets',
                    },
                  },
                },
              },
            },
          },
        },
        after('externalSecrets'),
      );
    }

    const pistisIssuer = `${scheme}://${args.pistisHost}.${args.domain}/oidc`;
    const ingressClass = args.ingressClass ?? 'nginx';
    let opaUrl: string | undefined;
    let storage: PlatformOutputs['storage'];
    let rooms: PlatformOutputs['rooms'];
    if (args.openbaoBootstrapped) {
      const secrets = after('externalSecrets');
      if (args.themisPort && scheme === 'https') {
        opaUrl = opa(
          namespace,
          versions.opaImage,
          args.opa?.replicas ?? 2,
          pistisIssuer,
          secretStore,
          secrets,
        );
      }
      if (args.storage) {
        storage = rustfs(
          namespace,
          versions.rustfsImage,
          args.storage,
          args.storageSize ?? '20Gi',
          {
            domain: args.domain,
            scheme,
            ingressClass,
            tlsIssuer: args.tlsIssuer,
          },
          secretStore,
          secrets,
        );
      }
      if (args.backup) {
        openbaoSnapshots(
          namespace,
          { openbao: versions.openbaoImage, rclone: versions.rcloneImage },
          args.backup,
          openbaoAddr,
          secrets,
        );
      }
      if (args.backup && args.storage) {
        filesBackup(
          namespace,
          versions.rcloneImage,
          args.backup,
          args.storage,
          `http://rustfs.${namespace}.svc.cluster.local:${RUSTFS_PORT}`,
          secrets,
        );
      }
      if (args.rooms) {
        rooms = livekit(
          namespace,
          versions.livekitImage,
          args.rooms,
          {
            domain: args.domain,
            scheme,
            ingressClass,
            tlsIssuer: args.tlsIssuer,
          },
          secretStore,
          secrets,
        );
      }
    }

    this.outputs = {
      target: 'kubernetes',
      domain: args.domain,
      scheme,
      pistisIssuer,
      otlpEndpoint: args.otlpEndpoint,
      opaUrl,
      storage,
      rooms,
      erasureLedger: erasureLedger(
        args.backup,
        args.openbaoBootstrapped ?? false,
      ),
      openbaoAddr,
      openbaoBootstrapped: args.openbaoBootstrapped ?? false,
      postgresHost: `${postgresCluster}-rw.${namespace}.svc.cluster.local`,
      rabbitmqHost: `${rabbitmqCluster}.${namespace}.svc.cluster.local`,
      kubernetes: {
        namespace,
        postgresCluster,
        rabbitmqCluster,
        ingressClass,
        tlsIssuer: args.tlsIssuer,
        secretStore,
      },
    };
    this.registerOutputs({ outputs: this.outputs });
  }
}

/**
 * OpenBao as plain resources (no chart): one server with file storage,
 * sealed until a person initializes and unseals it (BOOTSTRAP.md).
 * Returns its address inside the cluster.
 */
function openbao(
  namespace: string,
  image: string,
  storage: string,
  opts: pulumi.CustomResourceOptions,
): string {
  const name = 'openbao';
  const labels = { [LABEL]: name };
  const metadata = { name, namespace, labels: { ...labels, ...PART_OF } };
  const config = new k8s.core.v1.ConfigMap(
    name,
    {
      metadata,
      data: {
        'config.json': openbaoConfig(
          '/openbao/data',
          `http://${name}.${namespace}.svc.cluster.local:8200`,
        ),
      },
    },
    opts,
  );
  new k8s.apps.v1.StatefulSet(
    name,
    {
      metadata,
      spec: {
        serviceName: name,
        replicas: 1,
        selector: { matchLabels: labels },
        template: {
          metadata: { labels },
          spec: {
            securityContext: {
              runAsNonRoot: true,
              runAsUser: 100,
              fsGroup: 1000,
              seccompProfile: { type: 'RuntimeDefault' },
            },
            containers: [
              {
                name,
                image,
                args: ['server', '-config=/openbao/config/config.json'],
                ports: [{ name: 'http', containerPort: 8200 }],
                securityContext: {
                  allowPrivilegeEscalation: false,
                  capabilities: { drop: ['ALL'] },
                },
                volumeMounts: [
                  { name: 'config', mountPath: '/openbao/config' },
                  { name: 'data', mountPath: '/openbao/data' },
                ],
              },
            ],
            volumes: [{ name: 'config', configMap: { name } }],
          },
        },
        volumeClaimTemplates: [
          {
            metadata: { name: 'data' },
            spec: {
              accessModes: ['ReadWriteOnce'],
              resources: { requests: { storage } },
            },
          },
        ],
      },
    },
    { ...opts, dependsOn: [config] },
  );
  new k8s.core.v1.Service(
    name,
    {
      metadata,
      spec: {
        selector: labels,
        ports: [{ name: 'http', port: 8200, targetPort: 'http' }],
      },
    },
    opts,
  );
  return `http://${name}.${namespace}.svc.cluster.local:8200`;
}

/**
 * The shared OPA (CLAUDE.md, Decisions): a StatefulSet (each replica keeps
 * its last bundle on its own volume) behind one Service, its configuration
 * in a ConfigMap and its client secret from OpenBao. Ready once it has a
 * bundle (`/health?bundles`). Returns its address inside the cluster.
 */
function opa(
  namespace: string,
  image: string,
  replicas: number,
  pistisIssuer: string,
  store: string,
  opts: pulumi.CustomResourceOptions,
): string {
  const name = 'opa';
  const labels = { [LABEL]: name };
  const metadata = { name, namespace, labels: { ...labels, ...PART_OF } };
  const secret = externalSecret(
    `${name}-secrets`,
    namespace,
    store,
    { [OPA_SECRET_VARIABLE]: OPA_CLIENT.secretPath! },
    opts,
  );
  const config = new k8s.core.v1.ConfigMap(
    name,
    {
      metadata,
      data: {
        'opa.json': opaConfig(
          `http://themis.${namespace}.svc.cluster.local`,
          pistisIssuer,
        ),
      },
    },
    opts,
  );
  const probe = (path: string) => ({
    httpGet: { path, port: 'http' },
    periodSeconds: 10,
    timeoutSeconds: 5,
  });
  new k8s.apps.v1.StatefulSet(
    name,
    {
      metadata,
      spec: {
        serviceName: name,
        replicas,
        selector: { matchLabels: labels },
        template: {
          metadata: { labels },
          spec: {
            automountServiceAccountToken: false,
            securityContext: {
              runAsNonRoot: true,
              runAsUser: 1000,
              runAsGroup: 1000,
              fsGroup: 1000,
              seccompProfile: { type: 'RuntimeDefault' },
            },
            containers: [
              {
                name,
                image,
                args: opaArgs('/config/opa.json'),
                ports: [{ name: 'http', containerPort: OPA_PORT }],
                env: [
                  {
                    name: OPA_SECRET_VARIABLE,
                    valueFrom: {
                      secretKeyRef: {
                        name: `${name}-secrets`,
                        key: OPA_SECRET_VARIABLE,
                      },
                    },
                  },
                ],
                livenessProbe: probe('/health'),
                readinessProbe: probe('/health?bundles'),
                securityContext: {
                  allowPrivilegeEscalation: false,
                  readOnlyRootFilesystem: true,
                  capabilities: { drop: ['ALL'] },
                },
                volumeMounts: [
                  { name: 'config', mountPath: '/config' },
                  { name: 'data', mountPath: '/var/opa' },
                ],
              },
            ],
            volumes: [{ name: 'config', configMap: { name } }],
          },
        },
        volumeClaimTemplates: [
          {
            metadata: { name: 'data' },
            spec: {
              accessModes: ['ReadWriteOnce'],
              resources: { requests: { storage: '1Gi' } },
            },
          },
        ],
      },
    },
    { ...opts, dependsOn: [config, secret] },
  );
  new k8s.core.v1.Service(
    name,
    {
      metadata,
      spec: {
        selector: labels,
        ports: [{ name: 'http', port: OPA_PORT, targetPort: 'http' }],
      },
    },
    opts,
  );
  return `http://${name}.${namespace}.svc.cluster.local:${OPA_PORT}`;
}

/**
 * RustFS for Loculus's files (Proposal, open question 3): one server with
 * its own volume, its secret key from OpenBao (the path Loculus reads), and
 * a public route for signed URLs (no body size limit on nginx: uploads go
 * there directly). Returns its addresses.
 */
function rustfs(
  namespace: string,
  image: string,
  spec: StorageSpec,
  size: string,
  routing: {
    domain: string;
    scheme: 'http' | 'https';
    ingressClass: string;
    tlsIssuer?: string;
  },
  store: string,
  opts: pulumi.CustomResourceOptions,
): NonNullable<PlatformOutputs['storage']> {
  const name = 'rustfs';
  const labels = { [LABEL]: name };
  const metadata = { name, namespace, labels: { ...labels, ...PART_OF } };
  const secret = externalSecret(
    `${name}-secrets`,
    namespace,
    store,
    { [RUSTFS_SECRET_VARIABLE]: spec.secretPath },
    opts,
  );
  new k8s.apps.v1.StatefulSet(
    name,
    {
      metadata,
      spec: {
        serviceName: name,
        replicas: 1,
        selector: { matchLabels: labels },
        template: {
          metadata: { labels },
          spec: {
            automountServiceAccountToken: false,
            securityContext: {
              runAsNonRoot: true,
              runAsUser: 1000,
              runAsGroup: 1000,
              fsGroup: 1000,
              seccompProfile: { type: 'RuntimeDefault' },
            },
            containers: [
              {
                name,
                image,
                command: ['/usr/bin/rustfs'],
                args: ['/data'],
                ports: [{ name: 'http', containerPort: RUSTFS_PORT }],
                env: [
                  { name: RUSTFS_ACCESS_VARIABLE, value: spec.accessKeyId },
                  {
                    name: RUSTFS_SECRET_VARIABLE,
                    valueFrom: {
                      secretKeyRef: {
                        name: `${name}-secrets`,
                        key: RUSTFS_SECRET_VARIABLE,
                      },
                    },
                  },
                ],
                securityContext: {
                  allowPrivilegeEscalation: false,
                  capabilities: { drop: ['ALL'] },
                },
                volumeMounts: [{ name: 'data', mountPath: '/data' }],
              },
            ],
          },
        },
        volumeClaimTemplates: [
          {
            metadata: { name: 'data' },
            spec: {
              accessModes: ['ReadWriteOnce'],
              resources: { requests: { storage: size } },
            },
          },
        ],
      },
    },
    { ...opts, dependsOn: [secret] },
  );
  new k8s.core.v1.Service(
    name,
    {
      metadata,
      spec: {
        selector: labels,
        ports: [{ name: 'http', port: RUSTFS_PORT, targetPort: 'http' }],
      },
    },
    opts,
  );
  const host = `${spec.host}.${routing.domain}`;
  new k8s.networking.v1.Ingress(
    name,
    {
      metadata: {
        ...metadata,
        annotations: {
          ...(routing.tlsIssuer
            ? { 'cert-manager.io/cluster-issuer': routing.tlsIssuer }
            : {}),
          ...(routing.ingressClass === 'nginx'
            ? { 'nginx.ingress.kubernetes.io/proxy-body-size': '0' }
            : {}),
        },
      },
      spec: {
        ingressClassName: routing.ingressClass,
        tls: routing.tlsIssuer
          ? [{ hosts: [host], secretName: `${name}-tls` }]
          : undefined,
        rules: [
          {
            host,
            http: {
              paths: [
                {
                  path: '/',
                  pathType: 'Prefix',
                  backend: { service: { name, port: { name: 'http' } } },
                },
              ],
            },
          },
        ],
      },
    },
    opts,
  );
  return {
    endpoint: `http://${name}.${namespace}.svc.cluster.local:${RUSTFS_PORT}`,
    publicEndpoint: appUrl(routing.scheme, routing.domain, {
      host: spec.host,
      path: '/',
    }),
  };
}

/**
 * LiveKit for Synaxis's rooms (Proposal): one server on the host's network
 * (LiveKit's advice: media needs the node's own ports, its TCP and UDP
 * ports open there), so one replica and the old one stopped first; its
 * key's secret from OpenBao (the path Synaxis reads), its webhooks to
 * Synaxis inside the cluster, and a public route for signalling. Single
 * node: no Redis, so no egress yet. Returns its public address.
 */
function livekit(
  namespace: string,
  image: string,
  spec: RoomsSpec,
  routing: {
    domain: string;
    scheme: 'http' | 'https';
    ingressClass: string;
    tlsIssuer?: string;
  },
  store: string,
  opts: pulumi.CustomResourceOptions,
): NonNullable<PlatformOutputs['rooms']> {
  const name = 'livekit';
  const labels = { [LABEL]: name };
  const metadata = { name, namespace, labels: { ...labels, ...PART_OF } };
  const secretVariable = 'LIVEKIT_API_SECRET';
  const secret = externalSecret(
    `${name}-secrets`,
    namespace,
    store,
    { [secretVariable]: spec.secretPath },
    opts,
  );
  const webhook = `http://${spec.webhook.service}.${namespace}.svc.cluster.local${spec.webhook.path}`;
  new k8s.apps.v1.Deployment(
    name,
    {
      metadata,
      spec: {
        replicas: 1,
        strategy: { type: 'Recreate' },
        selector: { matchLabels: labels },
        template: {
          metadata: { labels },
          spec: {
            automountServiceAccountToken: false,
            hostNetwork: true,
            dnsPolicy: 'ClusterFirstWithHostNet',
            securityContext: {
              runAsNonRoot: true,
              runAsUser: 1000,
              seccompProfile: { type: 'RuntimeDefault' },
            },
            containers: [
              {
                name,
                image,
                ports: [
                  { name: 'http', containerPort: LIVEKIT_PORT },
                  { name: 'rtc-tcp', containerPort: LIVEKIT_RTC_TCP_PORT },
                  {
                    name: 'rtc-udp',
                    containerPort: LIVEKIT_RTC_UDP_PORT,
                    protocol: 'UDP',
                  },
                ],
                env: [
                  {
                    name: 'LIVEKIT_CONFIG',
                    value: livekitConfig(spec, webhook),
                  },
                  {
                    name: secretVariable,
                    valueFrom: {
                      secretKeyRef: {
                        name: `${name}-secrets`,
                        key: secretVariable,
                      },
                    },
                  },
                  // Kubernetes expands $(NAME) from the variable above.
                  {
                    name: LIVEKIT_KEYS_VARIABLE,
                    value: `${spec.apiKey}: $(${secretVariable})`,
                  },
                ],
                readinessProbe: {
                  httpGet: { path: '/', port: 'http' },
                },
                securityContext: {
                  allowPrivilegeEscalation: false,
                  readOnlyRootFilesystem: true,
                  capabilities: { drop: ['ALL'] },
                },
              },
            ],
          },
        },
      },
    },
    { ...opts, dependsOn: [secret] },
  );
  new k8s.core.v1.Service(
    name,
    {
      metadata,
      spec: {
        selector: labels,
        ports: [{ name: 'http', port: LIVEKIT_PORT, targetPort: 'http' }],
      },
    },
    opts,
  );
  const host = `${spec.host}.${routing.domain}`;
  new k8s.networking.v1.Ingress(
    name,
    {
      metadata: {
        ...metadata,
        annotations: routing.tlsIssuer
          ? { 'cert-manager.io/cluster-issuer': routing.tlsIssuer }
          : {},
      },
      spec: {
        ingressClassName: routing.ingressClass,
        tls: routing.tlsIssuer
          ? [{ hosts: [host], secretName: `${name}-tls` }]
          : undefined,
        rules: [
          {
            host,
            http: {
              paths: [
                {
                  path: '/',
                  pathType: 'Prefix',
                  backend: { service: { name, port: { name: 'http' } } },
                },
              ],
            },
          },
        ],
      },
    },
    opts,
  );
  return {
    url: appUrl(routing.scheme === 'https' ? 'wss' : 'ws', routing.domain, {
      host: spec.host,
      path: '/',
    }),
  };
}
