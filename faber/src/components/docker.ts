import * as docker from '@pulumi/docker';
import * as pulumi from '@pulumi/pulumi';
import * as random from '@pulumi/random';

import { NotDeployableError } from './environment.js';
import type {
  DockerPlatform,
  EnvVar,
  PlatformOutputs,
  RouteSpec,
  WorkloadSpec,
} from './model.js';
import {
  busPermissions,
  cpus,
  mebibytes,
  placeholders,
  routeUrl,
  type ServiceTarget,
} from './target.js';

/**
 * What the Docker platform runs, pinned: the same images as local
 * development (`../../../docker-compose.yml`), plus Traefik in front.
 */
export const DOCKER_IMAGES = {
  postgres: 'pgvector/pgvector:0.8.0-pg17',
  rabbitmq: 'rabbitmq:4.1-management',
  openbao: 'openbao/openbao:2.2.0',
  traefik: 'traefik:v3.3',
  curl: 'curlimages/curl:8.13.0',
};

const LABELS = [{ label: 'aether-os.part-of', value: 'aether-os' }];

/** Reads a value from OpenBao's KV engine (`secret/`), with the person's token. */
export type SecretReader = (path: string) => Promise<string>;

/**
 * A secret reader for whoever runs Pulumi: their own token in `BAO_TOKEN`
 * (never stored), at OpenBao's address where Pulumi runs. Each path holds
 * one value under `value`.
 */
export function openbaoReader(addr: string): SecretReader {
  return async (path) => {
    const token = process.env.BAO_TOKEN;
    if (!token) {
      throw new NotDeployableError(
        `Reading ${path} from OpenBao needs your token in BAO_TOKEN (deploy/platform/BOOTSTRAP.md)`,
      );
    }
    const response = await fetch(`${addr}/v1/secret/data/${path}`, {
      headers: { 'X-Vault-Token': token },
    });
    if (!response.ok) {
      throw new NotDeployableError(
        `OpenBao answered ${response.status} for ${path}: is it loaded (deploy/platform/BOOTSTRAP.md)?`,
      );
    }
    const body = (await response.json()) as {
      data?: { data?: { value?: string } };
    };
    const value = body.data?.data?.value;
    if (value === undefined) {
      throw new NotDeployableError(`${path} in OpenBao has no "value"`);
    }
    return value;
  };
}

/**
 * A service on plain Docker (one host, `DOCKER_HOST`): `replicas.min`
 * containers sharing a network alias (no autoscaling), a one-shot container
 * for migrations, its database role and bus user made by one-shot
 * containers against the platform's Postgres and RabbitMQ, secrets read
 * from OpenBao by Pulumi (kept encrypted in its state) and given as
 * environment variables, and its route as Traefik labels.
 */
export class DockerServiceTarget implements ServiceTarget {
  private readonly d: DockerPlatform;
  /** Secrets made here, by name: their keys' values. */
  private readonly values = new Map<
    string,
    pulumi.Output<Record<string, string>>
  >();
  private readonly images = new Map<string, docker.RemoteImage>();
  private labels: { label: string; value: string }[] = [];

  constructor(
    private readonly platform: PlatformOutputs,
    private readonly parent: pulumi.Resource,
    private readonly ports: Record<string, number>,
    private readonly readSecret: SecretReader,
  ) {
    if (!platform.docker) {
      throw new Error('The platform was deployed without the Docker target');
    }
    this.d = platform.docker;
  }

  private image(name: string): docker.RemoteImage {
    let image = this.images.get(name);
    if (!image) {
      image = new docker.RemoteImage(
        name.replace(/[^a-z0-9-]+/g, '-'),
        { name, keepLocally: true },
        { parent: this.parent },
      );
      this.images.set(name, image);
    }
    return image;
  }

  /** A container that runs once, waited for (`attach`). */
  private oneShot(
    name: string,
    image: string,
    command: string[],
    envs: pulumi.Input<string[]>,
    dependsOn: pulumi.Resource[] = [],
  ): docker.Container {
    return new docker.Container(
      name,
      {
        name,
        image: this.image(image).imageId,
        command,
        envs,
        attach: true,
        logs: true,
        mustRun: false,
        networksAdvanced: [{ name: this.d.network }],
        labels: LABELS,
      },
      { parent: this.parent, dependsOn, deleteBeforeReplace: true },
    );
  }

  database(service: string, database: string): string {
    const password = new random.RandomPassword(
      `${service}-db`,
      { length: 32, special: false },
      { parent: this.parent },
    );
    // Idempotent: the role (its password kept current) and the database.
    const sql = [
      "SELECT format('CREATE ROLE %I LOGIN', :'role') WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = :'role') \\gexec",
      "SELECT format('ALTER ROLE %I PASSWORD %L', :'role', :'pw') \\gexec",
      "SELECT format('CREATE DATABASE %I OWNER %I', :'db', :'role') WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = :'db') \\gexec",
    ].join('\n');
    this.oneShot(
      `${service}-database`,
      DOCKER_IMAGES.postgres,
      [
        'sh',
        '-c',
        'printf "%s\\n" "$SQL" | psql -v ON_ERROR_STOP=1 -v role="$ROLE" -v pw="$ROLE_PASSWORD" -v db="$DB"',
      ],
      pulumi
        .all([pulumi.secret(this.d.postgresAdminPassword), password.result])
        .apply(([admin, pw]) => [
          `PGHOST=${this.platform.postgresHost}`,
          'PGUSER=postgres',
          `PGPASSWORD=${admin}`,
          `ROLE=${database}`,
          `ROLE_PASSWORD=${pw}`,
          `DB=${database}`,
          `SQL=${sql}`,
        ]),
    );
    const name = `${service}-database`;
    this.values.set(
      name,
      password.result.apply((pw): Record<string, string> => ({
        username: database,
        password: pw,
      })),
    );
    return name;
  }

  busAccount(service: string): string {
    const password = new random.RandomPassword(
      `${service}-bus`,
      { length: 32, special: false },
      { parent: this.parent },
    );
    const api = `http://${this.platform.rabbitmqHost}:15672/api`;
    this.oneShot(
      `${service}-bus`,
      DOCKER_IMAGES.curl,
      [
        'sh',
        '-c',
        [
          `curl -fsS -u "admin:$ADMIN" -X PUT -H 'content-type: application/json' -d "$USER_BODY" "${api}/users/$NAME"`,
          `curl -fsS -u "admin:$ADMIN" -X PUT -H 'content-type: application/json' -d "$PERMISSIONS" "${api}/permissions/%2F/$NAME"`,
        ].join(' && '),
      ],
      pulumi
        .all([pulumi.secret(this.d.rabbitmqAdminPassword), password.result])
        .apply(([admin, pw]) => [
          `ADMIN=${admin}`,
          `NAME=${service}`,
          `USER_BODY=${JSON.stringify({ password: pw, tags: '' })}`,
          `PERMISSIONS=${JSON.stringify(busPermissions(service))}`,
        ]),
    );
    const name = `${service}-bus`;
    this.values.set(
      name,
      password.result.apply((pw): Record<string, string> => ({
        username: service,
        password: pw,
      })),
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
    const read = async () =>
      Object.fromEntries(
        await Promise.all(
          Object.entries(paths).map(
            async ([variable, path]) =>
              [variable, await this.readSecret(path)] as const,
          ),
        ),
      );
    this.values.set(name, pulumi.secret(pulumi.output(read())));
    return name;
  }

  serviceUrl(service: string): string {
    const port = this.ports[service];
    if (!port) {
      throw new Error(`No port for ${service}: it has no descriptor`);
    }
    return `http://${service}:${port}`;
  }

  route(route: RouteSpec): string {
    const { service } = route;
    const router = `traefik.http.routers.${service}`;
    const host = `${route.host}.${this.platform.domain}`;
    this.labels = [
      { label: 'traefik.enable', value: 'true' },
      { label: 'traefik.docker.network', value: this.d.network },
      {
        label: `${router}.rule`,
        value:
          route.path === '/'
            ? `Host(\`${host}\`)`
            : `Host(\`${host}\`) && PathPrefix(\`${route.path}\`)`,
      },
      {
        label: `${router}.entrypoints`,
        value: this.d.tls ? 'websecure' : 'web',
      },
      ...(this.d.tls
        ? [{ label: `${router}.tls.certresolver`, value: 'le' }]
        : []),
      {
        label: `traefik.http.services.${service}.loadbalancer.server.port`,
        value: String(route.port),
      },
    ];
    return routeUrl(this.platform.scheme, this.platform.domain, route);
  }

  private container(
    name: string,
    spec: WorkloadSpec,
    command: 'start' | 'migrate',
    extra: Partial<docker.ContainerArgs>,
    dependsOn: pulumi.Resource[],
  ): docker.Container {
    return new docker.Container(
      name,
      {
        name,
        image: this.image(spec.image).imageId,
        command: [command],
        envs: this.env(spec.env),
        networksAdvanced: [
          {
            name: this.d.network,
            aliases: command === 'start' ? [spec.service] : [],
          },
        ],
        readOnly: true,
        tmpfs: { '/tmp': 'rw,size=256m' },
        capabilities: { drops: ['ALL'] },
        securityOpts: ['no-new-privileges:true'],
        memory: mebibytes(spec.resources.memory),
        cpus: cpus(spec.resources.cpu),
        labels: [...LABELS, ...(command === 'start' ? this.labels : [])],
        ...extra,
      },
      { parent: this.parent, dependsOn, deleteBeforeReplace: true },
    );
  }

  migrationJob(spec: WorkloadSpec): pulumi.Resource {
    return this.container(
      `${spec.service}-migrate`,
      spec,
      'migrate',
      { attach: true, logs: true, mustRun: false },
      [],
    );
  }

  workload(
    spec: WorkloadSpec,
    options: { public: boolean; after: pulumi.Resource[] },
  ): void {
    for (let i = 1; i <= spec.replicas.min; i++) {
      this.container(
        `${spec.service}-${i}`,
        spec,
        'start',
        { restart: 'unless-stopped', wait: true, waitTimeout: 180 },
        options.after,
      );
    }
  }

  /** `NAME=value` lines, secrets resolved (and kept secret in Pulumi's state). */
  private env(env: EnvVar[]): pulumi.Output<string[]> {
    const lookup = (secret: string) => {
      const values = this.values.get(secret);
      if (!values) throw new Error(`No secret ${secret} was made`);
      return values;
    };
    return pulumi.all(
      env.map((variable): pulumi.Output<string> => {
        if ('value' in variable) {
          return pulumi.output(`${variable.name}=${variable.value}`);
        }
        if ('from' in variable) {
          return lookup(variable.from.secret).apply(
            (values) => `${variable.name}=${values[variable.from.key]}`,
          );
        }
        return lookup(variable.secret).apply((values) => {
          let value = variable.template;
          for (const key of placeholders(variable.template)) {
            value = value.replace(`{${key}}`, values[key]);
          }
          return `${variable.name}=${value}`;
        });
      }),
    );
  }
}

export interface DockerPlatformArgs {
  domain: string;
  /** Pistis's public host (its descriptor's route). */
  pistisHost: string;
  /** Let's Encrypt's account address: with it, Traefik serves HTTPS. */
  tlsEmail?: string;
  otlpEndpoint?: string;
  openbaoBootstrapped?: boolean;
  /** OpenBao's address where Pulumi runs (published on the host's loopback). */
  openbaoExternalAddr?: string;
}

/**
 * The shared platform on plain Docker (`deploy/platform`): a network,
 * Postgres (with pgvector), RabbitMQ, OpenBao (sealed until bootstrapped,
 * published on the host's loopback for Pulumi only) and Traefik in front
 * (ports 80 and 443, routes from the services' labels, the Docker socket
 * read-only). No Kubernetes, Helm or kind.
 */
export class DockerPlatformComponent extends pulumi.ComponentResource {
  readonly outputs: pulumi.Output<PlatformOutputs>;

  constructor(
    name: string,
    args: DockerPlatformArgs,
    opts?: pulumi.ComponentResourceOptions,
  ) {
    super('aether-os:faber:DockerPlatform', name, {}, opts);
    const parent = { parent: this };
    const tls = Boolean(args.tlsEmail);
    const scheme = tls ? 'https' : 'http';
    const network = new docker.Network(
      'aether',
      { name: 'aether', labels: LABELS },
      parent,
    );
    const image = (key: keyof typeof DOCKER_IMAGES) =>
      new docker.RemoteImage(
        `${key}-image`,
        { name: DOCKER_IMAGES[key], keepLocally: true },
        parent,
      ).imageId;
    const volume = (volumeName: string) =>
      new docker.Volume(
        volumeName,
        { name: volumeName, labels: LABELS },
        parent,
      );
    const password = (passwordName: string) =>
      new random.RandomPassword(
        passwordName,
        { length: 32, special: false },
        parent,
      ).result;
    const on = (alias: string) => [{ name: network.name, aliases: [alias] }];

    const postgresAdmin = password('postgres-admin');
    new docker.Container(
      'postgres',
      {
        name: 'aether-postgres',
        image: image('postgres'),
        envs: [pulumi.interpolate`POSTGRES_PASSWORD=${postgresAdmin}`],
        volumes: [
          {
            volumeName: volume('aether-postgres').name,
            containerPath: '/var/lib/postgresql/data',
          },
        ],
        networksAdvanced: on('postgres'),
        restart: 'unless-stopped',
        labels: LABELS,
      },
      parent,
    );

    const rabbitmqAdmin = password('rabbitmq-admin');
    new docker.Container(
      'rabbitmq',
      {
        name: 'aether-rabbitmq',
        // Its data is kept per node name, which comes from the host name.
        hostname: 'rabbitmq',
        image: image('rabbitmq'),
        envs: [
          'RABBITMQ_DEFAULT_USER=admin',
          pulumi.interpolate`RABBITMQ_DEFAULT_PASS=${rabbitmqAdmin}`,
        ],
        volumes: [
          {
            volumeName: volume('aether-rabbitmq').name,
            containerPath: '/var/lib/rabbitmq',
          },
        ],
        networksAdvanced: on('rabbitmq'),
        restart: 'unless-stopped',
        labels: LABELS,
      },
      parent,
    );

    new docker.Container(
      'openbao',
      {
        name: 'aether-openbao',
        image: image('openbao'),
        command: ['server'],
        envs: [
          `BAO_LOCAL_CONFIG=${JSON.stringify({
            storage: { file: { path: '/openbao/file' } },
            listener: { tcp: { address: '0.0.0.0:8200', tls_disable: true } },
            disable_mlock: true,
            ui: false,
          })}`,
        ],
        volumes: [
          {
            volumeName: volume('aether-openbao').name,
            containerPath: '/openbao/file',
          },
        ],
        ports: [{ internal: 8200, external: 8200, ip: '127.0.0.1' }],
        networksAdvanced: on('openbao'),
        restart: 'unless-stopped',
        labels: LABELS,
      },
      parent,
    );

    new docker.Container(
      'traefik',
      {
        name: 'aether-traefik',
        image: image('traefik'),
        command: [
          '--providers.docker=true',
          '--providers.docker.exposedByDefault=false',
          '--entrypoints.web.address=:80',
          ...(tls
            ? [
                '--entrypoints.websecure.address=:443',
                '--entrypoints.web.http.redirections.entrypoint.to=websecure',
                `--certificatesresolvers.le.acme.email=${args.tlsEmail}`,
                '--certificatesresolvers.le.acme.storage=/certs/acme.json',
                '--certificatesresolvers.le.acme.tlschallenge=true',
              ]
            : []),
        ],
        ports: [
          { internal: 80, external: 80 },
          ...(tls ? [{ internal: 443, external: 443 }] : []),
        ],
        volumes: [
          {
            hostPath: '/var/run/docker.sock',
            containerPath: '/var/run/docker.sock',
            readOnly: true,
          },
          {
            volumeName: volume('aether-traefik-certs').name,
            containerPath: '/certs',
          },
        ],
        networksAdvanced: [{ name: network.name }],
        restart: 'unless-stopped',
        labels: LABELS,
      },
      parent,
    );

    this.outputs = pulumi
      .all([network.name, postgresAdmin, rabbitmqAdmin])
      .apply(
        ([
          networkName,
          postgresPassword,
          rabbitmqPassword,
        ]): PlatformOutputs => ({
          target: 'docker',
          domain: args.domain,
          scheme,
          pistisIssuer: `${scheme}://${args.pistisHost}.${args.domain}/oidc`,
          otlpEndpoint: args.otlpEndpoint,
          openbaoAddr: 'http://openbao:8200',
          openbaoBootstrapped: args.openbaoBootstrapped ?? false,
          postgresHost: 'postgres',
          rabbitmqHost: 'rabbitmq',
          docker: {
            network: networkName,
            postgresAdminPassword: postgresPassword,
            rabbitmqAdminPassword: rabbitmqPassword,
            openbaoExternalAddr:
              args.openbaoExternalAddr ?? 'http://127.0.0.1:8200',
            tls,
          },
        }),
      );
    this.registerOutputs({ outputs: this.outputs });
  }
}
