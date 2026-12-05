import * as k8s from '@pulumi/kubernetes';
import * as pulumi from '@pulumi/pulumi';
import * as random from '@pulumi/random';

import { NotDeployableError } from './environment.js';
import type {
  EnvVar,
  KubernetesPlatform,
  PlatformOutputs,
  RouteSpec,
  WorkloadSpec,
} from './model.js';
import {
  busPermissions,
  placeholders,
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
  postgresImage: 'ghcr.io/cloudnative-pg/postgresql:17.5',
};

const LABEL = 'app.kubernetes.io/name';
const PART_OF = { 'app.kubernetes.io/part-of': 'aether-os' };

/** The secret the platform makes for a database's role. */
const databaseSecret = (database: string) => `${database}-db`;

/**
 * A service on Kubernetes: a Deployment, Service, HorizontalPodAutoscaler,
 * PodDisruptionBudget and NetworkPolicy; a Job for migrations; a
 * CloudNativePG `Database` (its role is the platform's); a RabbitMQ `User`
 * and `Permission` (the topology operator); an `ExternalSecret` from
 * OpenBao; an `Ingress` with cert-manager's certificate.
 */
export class KubernetesServiceTarget implements ServiceTarget {
  private readonly k: KubernetesPlatform;
  private readonly namespace: string;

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
    this.custom(name, 'external-secrets.io/v1beta1', 'ExternalSecret', {
      refreshInterval: '1h',
      secretStoreRef: { kind: 'ClusterSecretStore', name: this.k.secretStore },
      target: { name, creationPolicy: 'Owner' },
      data: Object.entries(paths).map(([variable, path]) => ({
        secretKey: variable,
        remoteRef: { key: path, property: 'value' },
      })),
    });
    return name;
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
    args: [command],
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
      let value = variable.template;
      for (const key of placeholders(variable.template)) {
        const part = `FABER_${variable.name}_${key.toUpperCase()}`;
        out.push({
          name: part,
          valueFrom: { secretKeyRef: { name: variable.secret, key } },
        });
        value = value.replace(`{${key}}`, `$(${part})`);
      }
      out.push({ name: variable.name, value });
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
  versions?: Partial<typeof KUBERNETES_VERSIONS>;
}

/**
 * The shared platform on Kubernetes (`deploy/platform`): a namespace; the
 * operators (cert-manager, CloudNativePG, External Secrets with their Helm
 * charts, the RabbitMQ cluster and topology operators from their
 * manifests) unless the cluster has them; one Postgres cluster with a role
 * per database, one RabbitMQ cluster, OpenBao (plain resources), and, once
 * OpenBao is bootstrapped, the secret store services read from.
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
    new k8s.apiextensions.CustomResource(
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
        },
      },
      { ...inNs, dependsOn: [...after('cnpg').dependsOn, ...roleSecrets] },
    );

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

    const secretStore = 'openbao';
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

    this.outputs = {
      target: 'kubernetes',
      domain: args.domain,
      scheme,
      pistisIssuer: `${scheme}://${args.pistisHost}.${args.domain}/oidc`,
      otlpEndpoint: args.otlpEndpoint,
      openbaoAddr,
      openbaoBootstrapped: args.openbaoBootstrapped ?? false,
      postgresHost: `${postgresCluster}-rw.${namespace}.svc.cluster.local`,
      rabbitmqHost: `${rabbitmqCluster}.${namespace}.svc.cluster.local`,
      kubernetes: {
        namespace,
        postgresCluster,
        rabbitmqCluster,
        ingressClass: args.ingressClass ?? 'nginx',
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
        'config.json': JSON.stringify({
          storage: { file: { path: '/openbao/data' } },
          listener: { tcp: { address: '0.0.0.0:8200', tls_disable: true } },
          disable_mlock: true,
          ui: false,
        }),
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
