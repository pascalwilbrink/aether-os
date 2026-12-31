import * as pulumi from '@pulumi/pulumi';

import { type Descriptor, zDescriptor } from '../descriptor.js';
import { pistisClients, pistisClientsTemplate } from './clients.js';
import { DockerPlatformComponent } from './docker.js';
import { NotDeployableError, serviceEnvironment } from './environment.js';
import { KubernetesPlatformComponent } from './kubernetes.js';
import type { PlatformOutputs } from './model.js';
import { AetherService } from './service.js';
import { busPermissions, erasureLedger } from './target.js';

// What each target makes, under Pulumi's mocks (CLAUDE.md, Rules): every
// resource registered, with its inputs; nothing reaches a cloud or Docker.
interface Made {
  type: string;
  name: string;
  inputs: Record<string, unknown>;
}
let made: Made[] = [];

void pulumi.runtime.setMocks(
  {
    newResource: (args) => {
      made.push({ type: args.type, name: args.name, inputs: args.inputs });
      const state: Record<string, unknown> = { ...args.inputs };
      if (args.type === 'random:index/randomPassword:RandomPassword') {
        state.result = `generated-${args.name}`;
      }
      if (args.type === 'docker:index/remoteImage:RemoteImage') {
        state.imageId = `sha256:${args.name}`;
      }
      return { id: `${args.name}-id`, state };
    },
    call: () => ({}),
  },
  'project',
  'stack',
  false,
);

/** Waits until every resource has registered (the mocks run asynchronously). */
async function settle(): Promise<void> {
  let count = -1;
  while (count !== made.length) {
    count = made.length;
    for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
  }
}

const value = <T>(output: pulumi.Output<T>): Promise<T> =>
  new Promise((resolve) => output.apply(resolve));

const kinds = () => made.map((m) => `${m.type} ${m.name}`).sort();
const find = (type: string, name?: string) => {
  const found = made.find(
    (m) => m.type === type && (name === undefined || m.name === name),
  );
  if (!found) throw new Error(`Nothing made: ${type} ${name ?? ''}`);
  return found;
};

const POLIS: Descriptor = zDescriptor.parse({
  service: 'polis',
  kind: 'nest-service',
  port: 3001,
  image: 'aether-os/polis',
  replicas: { min: 2, max: 4 },
  resources: { cpu: '250m', memory: '512Mi' },
  database: 'polis',
  bus: true,
  pistisClient: 'polis',
  calls: ['pistis'],
  route: { host: 'api', path: '/polis' },
  config: { OUTBOX_RELAY_INTERVAL_MS: '1000' },
  secrets: { PISTIS_CLIENT_SECRET: 'platform/pistis-clients/polis' },
});

const BASE = {
  domain: 'example.org',
  scheme: 'https',
  pistisIssuer: 'https://auth.example.org/oidc',
  otlpEndpoint: 'http://collector:4318',
  openbaoBootstrapped: true,
} as const;

const KUBERNETES: PlatformOutputs = {
  ...BASE,
  target: 'kubernetes',
  openbaoAddr: 'http://openbao.aether.svc.cluster.local:8200',
  postgresHost: 'aether-postgres-rw.aether.svc.cluster.local',
  rabbitmqHost: 'aether-rabbitmq.aether.svc.cluster.local',
  kubernetes: {
    namespace: 'aether',
    postgresCluster: 'aether-postgres',
    rabbitmqCluster: 'aether-rabbitmq',
    ingressClass: 'nginx',
    tlsIssuer: 'letsencrypt',
    secretStore: 'openbao',
  },
};

const DOCKER: PlatformOutputs = {
  ...BASE,
  target: 'docker',
  openbaoAddr: 'http://openbao:8200',
  postgresHost: 'postgres',
  rabbitmqHost: 'rabbitmq',
  docker: {
    network: 'aether',
    postgresAdminPassword: 'admin-password',
    rabbitmqAdminPassword: 'admin-password',
    openbaoExternalAddr: 'http://127.0.0.1:8200',
    tls: true,
  },
};

const IMAGE = 'ghcr.io/pascalwilbrink/aether-os/polis:sha-1234';

beforeEach(() => {
  made = [];
});

describe('a service on Kubernetes', () => {
  it('makes its database, bus account, secrets, route, migration and workload', async () => {
    new AetherService('polis', {
      descriptor: POLIS,
      uses: ['PISTIS_ISSUER'],
      platform: KUBERNETES,
      image: IMAGE,
      ports: { pistis: 3003 },
    });
    await settle();
    expect(kinds()).toMatchSnapshot();

    const deployment = find('kubernetes:apps/v1:Deployment').inputs as {
      spec: {
        replicas?: number;
        template: {
          spec: {
            securityContext: Record<string, unknown>;
            serviceAccountName?: string;
            automountServiceAccountToken?: boolean;
            containers: {
              env: { name: string; value?: string; valueFrom?: unknown }[];
              securityContext: Record<string, unknown>;
            }[];
          };
        };
      };
    };
    // The HPA owns the replica count.
    expect(deployment.spec.replicas).toBeUndefined();
    const pod = deployment.spec.template.spec;
    expect(pod.securityContext).toMatchObject({ runAsNonRoot: true });
    const [container] = pod.containers;
    expect(container.securityContext).toMatchObject({
      readOnlyRootFilesystem: true,
      allowPrivilegeEscalation: false,
    });
    const env = Object.fromEntries(container.env.map((e) => [e.name, e]));
    expect(env.PISTIS_ISSUER.value).toBe('https://auth.example.org/oidc');
    expect(env.PISTIS_URL.value).toBe('http://pistis.aether.svc.cluster.local');
    // Its secrets as paths, loaded when it starts with its own identity.
    expect(env.PISTIS_CLIENT_SECRET).toBeUndefined();
    expect(env.OPENBAO_SECRETS.value).toBe(
      'PISTIS_CLIENT_SECRET=platform/pistis-clients/polis',
    );
    expect(env.OPENBAO_ADDR.value).toBe(
      'http://openbao.aether.svc.cluster.local:8200',
    );
    expect(env.OPENBAO_ROLE.value).toBe('polis');
    expect(env.OPENBAO_TOKEN).toBeUndefined();
    expect(pod.serviceAccountName).toBe('polis');
    expect(pod.automountServiceAccountToken).toBe(true);
    expect(JSON.stringify(container.env)).not.toContain('generated-');
    expect(made.some((m) => m.type.includes('ExternalSecret'))).toBe(false);

    // The migrations need no OpenBao: no service account token there.
    const job = find('kubernetes:batch/v1:Job').inputs as {
      spec: {
        template: {
          spec: {
            serviceAccountName?: string;
            automountServiceAccountToken?: boolean;
          };
        };
      };
    };
    expect(job.spec.template.spec.serviceAccountName).toBeUndefined();
    expect(job.spec.template.spec.automountServiceAccountToken).toBe(false);
  });

  it('refuses to deploy a service with secrets before OpenBao is bootstrapped', () => {
    expect(
      () =>
        new AetherService('polis-early', {
          descriptor: POLIS,
          uses: ['PISTIS_ISSUER'],
          platform: { ...KUBERNETES, openbaoBootstrapped: false },
          image: IMAGE,
          ports: { pistis: 3003 },
        }),
    ).toThrow(NotDeployableError);
  });

  it('refuses a variable the platform has no answer for yet', async () => {
    expect(() =>
      serviceEnvironment(POLIS, ['OPA_URL'], KUBERNETES, {
        serviceUrl: () => '',
      }),
    ).toThrow(NotDeployableError);
  });
});

describe('a service on Docker', () => {
  it('runs a container per replica, its migrations first, behind Traefik', async () => {
    const read = vi.fn((path: string) => Promise.resolve(`value of ${path}`));
    const service = new AetherService('polis', {
      descriptor: POLIS,
      uses: ['PISTIS_ISSUER'],
      platform: DOCKER,
      image: IMAGE,
      ports: { pistis: 3003 },
      readSecret: read,
    });
    await settle();
    expect(kinds()).toMatchSnapshot();
    expect(service.url).toBe('https://api.example.org/polis');
    // Pulumi reads only its token; it loads its secrets itself.
    expect(read.mock.calls).toEqual([
      ['platform/services/polis/openbao-token'],
    ]);
    const input = find('docker:index/container:Container', 'polis-1').inputs
      .envs as string[] | { value: string[] };
    const envs = Array.isArray(input) ? input : input.value;
    expect(envs).toEqual(
      expect.arrayContaining([
        'OPENBAO_ADDR=http://openbao:8200',
        'OPENBAO_SECRETS=PISTIS_CLIENT_SECRET=platform/pistis-clients/polis',
        'OPENBAO_TOKEN=value of platform/services/polis/openbao-token',
      ]),
    );
    expect(envs.some((e) => e.startsWith('PISTIS_CLIENT_SECRET='))).toBe(false);

    const containers = made.filter(
      (m) => m.type === 'docker:index/container:Container',
    );
    const replicas = containers.filter((c) => /^polis-\d$/.test(c.name));
    expect(replicas.map((c) => c.name)).toEqual(['polis-1', 'polis-2']);
    const migrate = find('docker:index/container:Container', 'polis-migrate')
      .inputs as { attach: boolean; command: string[] };
    expect(migrate.attach).toBe(true);
    expect(migrate.command).toEqual(['migrate']);
  });
});

describe('the platform', () => {
  it('on Kubernetes installs the operators only when asked', async () => {
    const platform = new KubernetesPlatformComponent('platform', {
      domain: 'example.org',
      pistisHost: 'auth',
      databases: ['polis', 'agora'],
      installOperators: false,
    });
    await settle();
    expect(
      made.filter((m) => m.type.startsWith('kubernetes:helm')),
    ).toHaveLength(0);
    expect(kinds()).toMatchSnapshot();
    expect(platform.outputs.pistisIssuer).toBe('http://auth.example.org/oidc');

    made = [];
    new KubernetesPlatformComponent('platform-with-operators', {
      domain: 'example.org',
      pistisHost: 'auth',
      databases: ['polis'],
    });
    await settle();
    expect(
      made
        .filter((m) => /helm|yaml\/v2/.test(m.type))
        .map((m) => m.name)
        .sort(),
    ).toEqual([
      'cert-manager',
      'cnpg-system',
      'external-secrets',
      'rabbitmq-cluster-operator',
      'rabbitmq-topology-operator',
    ]);
  });

  it('on Docker runs Postgres, RabbitMQ, OpenBao and Traefik, with no Kubernetes', async () => {
    const platform = new DockerPlatformComponent('platform', {
      domain: 'example.org',
      pistisHost: 'auth',
    });
    await settle();
    expect(made.some((m) => m.type.startsWith('kubernetes:'))).toBe(false);
    expect(kinds()).toMatchSnapshot();
    const outputs = await value(platform.outputs);
    expect(outputs).toMatchObject({
      target: 'docker',
      scheme: 'http',
      pistisIssuer: 'http://auth.example.org/oidc',
      openbaoBootstrapped: false,
    });
  });
});

const PISTIS: Descriptor = zDescriptor.parse({
  ...POLIS,
  service: 'pistis',
  port: 3003,
  image: 'aether-os/pistis',
  database: 'pistis',
  pistisClient: undefined,
  calls: [],
  route: { host: 'auth', path: '/' },
  config: {},
  secrets: {},
});

const IRIS: Descriptor = zDescriptor.parse({
  service: 'iris',
  kind: 'next-app',
  port: 3000,
  image: 'aether-os/iris',
  replicas: { min: 2, max: 2 },
  resources: { cpu: '250m', memory: '512Mi' },
  pistisClient: 'iris',
  calls: ['polis'],
  route: { host: 'app', path: '/' },
  secrets: { IRIS_SESSION_SECRET: 'platform/services/iris/session-secret' },
});

const CLIENTS = pistisClients([POLIS, IRIS, PISTIS]);

describe("Pistis's clients", () => {
  it('are every descriptor’s, with secrets only as placeholders', () => {
    expect(CLIENTS.map((c) => `${c.id} ${c.kind}`)).toEqual([
      'iris app',
      'keramos loopback',
      'polis service',
    ]);
    const clients = JSON.parse(
      pistisClientsTemplate(CLIENTS, 'https', 'example.org'),
    ) as Record<string, unknown>[];
    expect(clients).toEqual([
      {
        client_id: 'iris',
        redirect_uris: ['https://app.example.org/auth/callback'],
        post_logout_redirect_uris: ['https://app.example.org/'],
        grant_types: ['authorization_code', 'refresh_token'],
        token_endpoint_auth_method: 'none',
      },
      // Keramos, every deployment's: any loopback port.
      {
        client_id: 'keramos',
        application_type: 'native',
        redirect_uris: ['http://127.0.0.1/callback'],
        grant_types: ['authorization_code', 'refresh_token'],
        token_endpoint_auth_method: 'none',
      },
      expect.objectContaining({
        client_id: 'polis',
        client_secret: '{CLIENT_SECRET_POLIS}',
        grant_types: ['client_credentials'],
        platform_permissions: ['platform:read'],
      }),
    ]);
  });

  it('include a mobile app’s, native, with an App Link on its app’s host', () => {
    const clients = pistisClients(
      [POLIS, IRIS, PISTIS],
      [
        {
          service: 'android',
          kind: 'mobile-app',
          pistisClient: 'aether-android',
          appLinks: 'iris',
          redirectScheme: 'dev.aetheros.app',
        },
      ],
    );
    expect(clients.map((c) => `${c.id} ${c.kind}`)).toEqual([
      'aether-android native',
      'iris app',
      'keramos loopback',
      'polis service',
    ]);
    const [android] = JSON.parse(
      pistisClientsTemplate(clients, 'https', 'example.org'),
    ) as Record<string, unknown>[];
    expect(android).toEqual({
      client_id: 'aether-android',
      application_type: 'native',
      redirect_uris: [
        'https://app.example.org/app/oauth/callback',
        'dev.aetheros.app:/oauth/callback',
      ],
      grant_types: ['authorization_code', 'refresh_token'],
      token_endpoint_auth_method: 'none',
    });
  });

  it('refuse a mobile app whose App Links aren’t on a described app', () => {
    expect(() =>
      pistisClients(
        [POLIS, IRIS, PISTIS],
        [
          {
            service: 'android',
            kind: 'mobile-app',
            pistisClient: 'aether-android',
            appLinks: 'polis',
          },
        ],
      ),
    ).toThrow(/isn't a described app with a route/);
  });

  it('reach Pistis as placeholders it fills from OpenBao when it starts', async () => {
    new AetherService('pistis', {
      descriptor: PISTIS,
      uses: ['PISTIS_CLIENTS'],
      platform: KUBERNETES,
      image: IMAGE,
      ports: {},
      pistisClients: CLIENTS,
    });
    await settle();
    const deployment = find('kubernetes:apps/v1:Deployment').inputs as {
      spec: {
        template: {
          spec: { containers: { env: { name: string; value?: string }[] }[] };
        };
      };
    };
    const env = Object.fromEntries(
      deployment.spec.template.spec.containers[0].env.map((e) => [
        e.name,
        e.value,
      ]),
    );
    expect(env.PISTIS_CLIENTS).toContain(
      '"client_secret":"{CLIENT_SECRET_POLIS}"',
    );
    expect(env.OPENBAO_SECRETS).toBe(
      'CLIENT_SECRET_POLIS=platform/pistis-clients/polis',
    );
    expect(env.OPENBAO_TEMPLATES).toBe('PISTIS_CLIENTS');
    expect(env.OPENBAO_ROLE).toBe('pistis');
  });

  it('reach Pistis on Docker without Pulumi reading their secrets', async () => {
    const read = vi.fn(() => Promise.resolve('pistis-token'));
    new AetherService('pistis', {
      descriptor: PISTIS,
      uses: ['PISTIS_CLIENTS'],
      platform: DOCKER,
      image: IMAGE,
      ports: {},
      pistisClients: CLIENTS,
      readSecret: read,
    });
    await settle();
    expect(read.mock.calls).toEqual([
      ['platform/services/pistis/openbao-token'],
    ]);
    // A secret input reaches the mocks wrapped, its value inside.
    const input = find('docker:index/container:Container', 'pistis-1').inputs
      .envs as string[] | { value: string[] };
    const envs = Array.isArray(input) ? input : input.value;
    const clients = envs.find((e) => e.startsWith('PISTIS_CLIENTS='))!;
    expect(
      (
        JSON.parse(clients.slice('PISTIS_CLIENTS='.length)) as {
          client_id: string;
          client_secret?: string;
        }[]
      ).find((client) => client.client_id === 'polis')?.client_secret,
    ).toBe('{CLIENT_SECRET_POLIS}');
    expect(envs).toContain('OPENBAO_TEMPLATES=PISTIS_CLIENTS');
  });
});

describe('an app', () => {
  it('runs its image’s own command, at its route, with links to other apps', async () => {
    new AetherService('iris', {
      descriptor: IRIS,
      uses: ['PISTIS_ISSUER'],
      platform: KUBERNETES,
      image: 'ghcr.io/pascalwilbrink/aether-os/iris:sha-1234',
      ports: { polis: 3001 },
    });
    new AetherService('proxenos', {
      descriptor: zDescriptor.parse({
        ...POLIS,
        service: 'proxenos',
        database: undefined,
        calls: ['iris'],
        route: undefined,
      }),
      uses: [],
      platform: KUBERNETES,
      image: IMAGE,
      ports: {},
      apps: { iris: { host: 'app', path: '/' } },
    });
    await settle();
    const containers = made
      .filter((m) => m.type === 'kubernetes:apps/v1:Deployment')
      .map(
        (m) =>
          (
            m.inputs as {
              spec: {
                template: {
                  spec: {
                    containers: {
                      args?: string[];
                      env: { name: string; value?: string }[];
                    }[];
                  };
                };
              };
            }
          ).spec.template.spec.containers[0],
      );
    const [iris, proxenos] = containers;
    expect(iris.args).toBeUndefined();
    const env = Object.fromEntries(iris.env.map((e) => [e.name, e.value]));
    expect(env).toMatchObject({
      IRIS_CLIENT_ID: 'iris',
      IRIS_URL: 'https://app.example.org',
      POLIS_URL: 'http://polis.aether.svc.cluster.local',
    });
    expect(env.LOG_FORMAT).toBeUndefined();
    expect(made.some((m) => m.type === 'kubernetes:batch/v1:Job')).toBe(false);
    expect(proxenos.env.find((e) => e.name === 'IRIS_URL')?.value).toBe(
      'https://app.example.org',
    );
  });
});

describe('the shared OPA and the storage', () => {
  const STORAGE = {
    host: 'files',
    bucket: 'loculus',
    accessKeyId: 'loculus',
    secretPath: 'platform/services/loculus/s3-secret-access-key',
  };

  it('on Docker start once OpenBao is bootstrapped, OPA only with TLS', async () => {
    const read = vi.fn((path: string) => Promise.resolve(`value of ${path}`));
    const platform = new DockerPlatformComponent('platform', {
      domain: 'example.org',
      pistisHost: 'auth',
      tlsEmail: 'ops@example.org',
      openbaoBootstrapped: true,
      themisPort: 3016,
      storage: STORAGE,
      readSecret: read,
    });
    await settle();
    expect(await value(platform.outputs)).toMatchObject({
      opaUrl: 'http://opa:8181',
      storage: {
        endpoint: 'http://rustfs:9000',
        publicEndpoint: 'https://files.example.org',
      },
    });
    const opa = find('docker:index/container:Container', 'opa').inputs as {
      uploads: { content: string }[];
    };
    const config = JSON.parse(opa.uploads[0].content) as {
      services: {
        themis: {
          url: string;
          credentials: {
            oauth2: { token_url: string; client_secret: string };
          };
        };
      };
    };
    expect(config.services.themis.url).toBe('http://themis:3016/v1');
    expect(config.services.themis.credentials.oauth2).toMatchObject({
      token_url: 'https://auth.example.org/oidc/token',
      client_secret: '${OPA_CLIENT_SECRET}',
    });
    expect(read).toHaveBeenCalledWith('platform/pistis-clients/opa');
    expect(read).toHaveBeenCalledWith(STORAGE.secretPath);
    // The secret reaches OPA's environment, never its configuration file.
    expect(opa.uploads[0].content).not.toContain('value of');

    made = [];
    const plain = new DockerPlatformComponent('plain', {
      domain: 'example.org',
      pistisHost: 'auth',
      openbaoBootstrapped: true,
      themisPort: 3016,
      readSecret: read,
    });
    await settle();
    expect(made.some((m) => m.name === 'opa')).toBe(false);
    expect((await value(plain.outputs)).opaUrl).toBeUndefined();
  });

  it('on Kubernetes run as StatefulSets with secrets from OpenBao', async () => {
    const platform = new KubernetesPlatformComponent('platform', {
      domain: 'example.org',
      pistisHost: 'auth',
      databases: ['loculus'],
      installOperators: false,
      tlsIssuer: 'letsencrypt',
      openbaoBootstrapped: true,
      themisPort: 3016,
      storage: STORAGE,
    });
    await settle();
    expect(
      made
        .filter((m) => m.type === 'kubernetes:apps/v1:StatefulSet')
        .map((m) => m.name)
        .sort(),
    ).toEqual(['opa', 'openbao', 'rustfs']);
    expect(platform.outputs).toMatchObject({
      opaUrl: 'http://opa.aether.svc.cluster.local:8181',
      storage: {
        endpoint: 'http://rustfs.aether.svc.cluster.local:9000',
        publicEndpoint: 'https://files.example.org',
      },
    });
    const config = find('kubernetes:core/v1:ConfigMap', 'opa').inputs as {
      data: { 'opa.json': string };
    };
    expect(config.data['opa.json']).toContain(
      '"url":"http://themis.aether.svc.cluster.local/v1"',
    );
    const ingress = find('kubernetes:networking.k8s.io/v1:Ingress', 'rustfs')
      .inputs as { metadata: { annotations: Record<string, string> } };
    expect(ingress.metadata.annotations).toMatchObject({
      'nginx.ingress.kubernetes.io/proxy-body-size': '0',
    });
  });
});

describe('rooms (LiveKit)', () => {
  const ROOMS = {
    host: 'rooms',
    apiKey: 'synaxis',
    secretPath: 'platform/livekit/api-secret',
    webhook: { service: 'synaxis', port: 3021, path: '/v1/livekit/webhook' },
  };

  it('on Docker start once OpenBao is bootstrapped, media on the host', async () => {
    const read = vi.fn((path: string) => Promise.resolve(`value of ${path}`));
    const before = new DockerPlatformComponent('before', {
      domain: 'example.org',
      pistisHost: 'auth',
      rooms: ROOMS,
      readSecret: read,
    });
    await settle();
    expect(made.some((m) => m.name === 'livekit')).toBe(false);
    expect((await value(before.outputs)).rooms).toBeUndefined();

    made = [];
    const platform = new DockerPlatformComponent('platform', {
      domain: 'example.org',
      pistisHost: 'auth',
      tlsEmail: 'ops@example.org',
      openbaoBootstrapped: true,
      rooms: ROOMS,
      readSecret: read,
    });
    await settle();
    expect((await value(platform.outputs)).rooms).toEqual({
      url: 'wss://rooms.example.org',
    });
    const livekit = find('docker:index/container:Container', 'livekit')
      .inputs as {
      envs: string[] | { value: string[] };
      ports: { internal: number; external: number; protocol?: string }[];
      labels: { label: string; value: string }[];
    };
    // With a secret in it, the list reaches the mocks wrapped as one.
    const envs = Array.isArray(livekit.envs)
      ? livekit.envs
      : livekit.envs.value;
    const config = JSON.parse(
      envs
        .find((env) => env.startsWith('LIVEKIT_CONFIG='))!
        .slice('LIVEKIT_CONFIG='.length),
    ) as { webhook: { api_key: string; urls: string[] }; rtc: object };
    expect(config.webhook).toEqual({
      api_key: 'synaxis',
      urls: ['http://synaxis:3021/v1/livekit/webhook'],
    });
    expect(config.rtc).toMatchObject({ use_external_ip: true });
    expect(envs).toContain(
      'LIVEKIT_KEYS=synaxis: value of platform/livekit/api-secret',
    );
    expect(livekit.ports).toEqual([
      { internal: 7881, external: 7881 },
      { internal: 7882, external: 7882, protocol: 'udp' },
    ]);
    expect(
      livekit.labels.some((l) => l.value.includes('rooms.example.org')),
    ).toBe(true);
  });

  it('on Kubernetes run on the host network, the secret from OpenBao', async () => {
    const platform = new KubernetesPlatformComponent('platform', {
      domain: 'example.org',
      pistisHost: 'auth',
      databases: ['synaxis'],
      installOperators: false,
      tlsIssuer: 'letsencrypt',
      openbaoBootstrapped: true,
      rooms: ROOMS,
    });
    await settle();
    expect(platform.outputs.rooms).toEqual({ url: 'wss://rooms.example.org' });
    const deployment = find('kubernetes:apps/v1:Deployment', 'livekit')
      .inputs as {
      spec: {
        replicas: number;
        template: {
          spec: {
            hostNetwork: boolean;
            containers: { env: { name: string; value?: string }[] }[];
          };
        };
      };
    };
    expect(deployment.spec.replicas).toBe(1);
    expect(deployment.spec.template.spec.hostNetwork).toBe(true);
    const env = deployment.spec.template.spec.containers[0].env;
    expect(env.map((e) => e.name)).toEqual([
      'LIVEKIT_CONFIG',
      'LIVEKIT_API_SECRET',
      'LIVEKIT_KEYS',
    ]);
    expect(env[2].value).toBe('synaxis: $(LIVEKIT_API_SECRET)');
    expect(env[0].value).toContain(
      'http://synaxis.aether.svc.cluster.local/v1/livekit/webhook',
    );
    const secret = find(
      'kubernetes:external-secrets.io/v1beta1:ExternalSecret',
      'livekit-secrets',
    ).inputs as { spec: { data: { remoteRef: { key: string } }[] } };
    expect(secret.spec.data[0].remoteRef.key).toBe(ROOMS.secretPath);
  });

  it('give LIVEKIT_URL to who reads it, and nothing without rooms', () => {
    const env = (platform: PlatformOutputs) =>
      serviceEnvironment({ ...POLIS, secrets: {} }, ['LIVEKIT_URL'], platform, {
        serviceUrl: (s) => `http://${s}`,
        databaseSecret: 'db',
        busSecret: 'bus',
      }).find((e) => e.name === 'LIVEKIT_URL');
    expect(
      env({ ...DOCKER, rooms: { url: 'wss://rooms.example.org' } }),
    ).toEqual({ name: 'LIVEKIT_URL', value: 'wss://rooms.example.org' });
    expect(env(DOCKER)).toBeUndefined();
  });
});

describe('backups', () => {
  const BACKUP = {
    endpoint: 'https://s3.example.net',
    bucket: 'aether-backups',
    region: 'eu-1',
    accessKeyId: 'backup-key',
    prefix: 'prod/',
  };
  const STORAGE = {
    host: 'files',
    bucket: 'loculus',
    accessKeyId: 'loculus',
    secretPath: 'platform/services/loculus/s3-secret-access-key',
  };

  it('give the erasure ledger to who reads it, with its own key, only once it has one', () => {
    const uses = [
      'ERASURE_LEDGER_ENDPOINT',
      'ERASURE_LEDGER_BUCKET',
      'ERASURE_LEDGER_PREFIX',
      'ERASURE_LEDGER_REGION',
      'ERASURE_LEDGER_ACCESS_KEY_ID',
      'ERASURE_LEDGER_SECRET_ACCESS_KEY',
    ] as const;
    expect(erasureLedger(BACKUP, true)).toBeUndefined();
    expect(
      erasureLedger({ ...BACKUP, ledgerAccessKeyId: 'ledger-key' }, false),
    ).toBeUndefined();
    const ledger = erasureLedger(
      { ...BACKUP, region: undefined, ledgerAccessKeyId: 'ledger-key' },
      true,
    );
    expect(ledger).toEqual({
      endpoint: 'https://s3.example.net',
      bucket: 'aether-backups',
      region: 'us-east-1',
      prefix: 'prod/',
      accessKeyId: 'ledger-key',
    });
    const env = (platform: PlatformOutputs) =>
      serviceEnvironment(POLIS, [...uses], platform, {
        serviceUrl: (s) => `http://${s}`,
        databaseSecret: 'db',
        busSecret: 'bus',
        openbaoIdentity: [{ name: 'OPENBAO_TOKEN', value: 'token' }],
      });
    const bootstrapped = { ...DOCKER, openbaoBootstrapped: true };
    const withLedger = env({ ...bootstrapped, erasureLedger: ledger });
    expect(
      withLedger.filter((e) => e.name.startsWith('ERASURE_LEDGER_')),
    ).toEqual([
      { name: 'ERASURE_LEDGER_ACCESS_KEY_ID', value: 'ledger-key' },
      { name: 'ERASURE_LEDGER_BUCKET', value: 'aether-backups' },
      { name: 'ERASURE_LEDGER_ENDPOINT', value: 'https://s3.example.net' },
      { name: 'ERASURE_LEDGER_PREFIX', value: 'prod/' },
      { name: 'ERASURE_LEDGER_REGION', value: 'us-east-1' },
    ]);
    // The secret key is loaded by the service, never passed as a value.
    expect(
      withLedger.find((e) => e.name === 'OPENBAO_SECRETS')?.value,
    ).toContain(
      'ERASURE_LEDGER_SECRET_ACCESS_KEY=platform/backups/ledger-secret-access-key',
    );
    const without = env(bootstrapped);
    expect(without.some((e) => e.name.startsWith('ERASURE_LEDGER_'))).toBe(
      false,
    );
    expect(
      without.find((e) => e.name === 'OPENBAO_SECRETS')?.value,
    ).not.toContain('ERASURE_LEDGER');
  });

  it('on Docker take base backups over the socket and move them with the files', async () => {
    const read = vi.fn((path: string) => Promise.resolve(`value of ${path}`));
    new DockerPlatformComponent('before', {
      domain: 'example.org',
      pistisHost: 'auth',
      backup: BACKUP,
      readSecret: read,
    });
    await settle();
    expect(made.some((m) => m.name === 'postgres-backup')).toBe(false);

    made = [];
    new DockerPlatformComponent('platform', {
      domain: 'example.org',
      pistisHost: 'auth',
      openbaoBootstrapped: true,
      storage: STORAGE,
      backup: BACKUP,
      readSecret: read,
    });
    await settle();
    const postgres = find('docker:index/container:Container', 'postgres')
      .inputs as { volumes: { containerPath: string }[] };
    const backup = find('docker:index/container:Container', 'postgres-backup')
      .inputs as {
      command: string[];
      volumes: { containerPath: string }[];
    };
    // Over the socket both mount, so Postgres opens no replication access.
    for (const container of [postgres, backup]) {
      expect(container.volumes.map((v) => v.containerPath)).toContain(
        '/var/run/postgresql',
      );
    }
    expect(backup.command[0]).toContain('pg_basebackup -h /var/run/postgresql');
    expect(backup.command[0]).toContain('sleep 21600');
    const upload = find('docker:index/container:Container', 'backup-upload')
      .inputs as {
      command: string[];
      envs: unknown[] | { value: unknown[] };
    };
    // With a secret inside, the mocks hand the list over wrapped.
    const envs = (
      Array.isArray(upload.envs) ? upload.envs : upload.envs.value
    ).map((e) => String(e));
    expect(envs).toContain(
      'RCLONE_CONFIG_BACKUP_ENDPOINT=https://s3.example.net',
    );
    expect(envs).toContain('RCLONE_CONFIG_FILES_ENDPOINT=http://rustfs:9000');
    expect(upload.command[0]).toContain(
      'rclone move /backups/postgres backup:aether-backups/prod/postgres',
    );
    expect(upload.command[0]).toContain('--min-age 35d');
    expect(upload.command[0]).toContain(
      'rclone sync files:loculus backup:aether-backups/prod/files',
    );
    expect(read).toHaveBeenCalledWith('platform/backups/secret-access-key');

    // OpenBao on Raft, its snapshots taken hourly with a token of their own.
    const openbao = find('docker:index/container:Container', 'openbao')
      .inputs as { envs: string[] };
    expect(openbao.envs[0]).toContain('"raft":{"path":"/openbao/file"');
    const snapshot = find(
      'docker:index/container:Container',
      'openbao-snapshot',
    ).inputs as { command: string[] };
    expect(snapshot.command[0]).toContain('bao operator raft snapshot save');
    expect(read).toHaveBeenCalledWith('platform/backups/openbao-token');
    expect(upload.command[0]).toContain(
      'rclone move /backups/openbao backup:aether-backups/prod/openbao',
    );
  });

  it('on Kubernetes archive to the bucket with Barman and copy the files hourly', async () => {
    new KubernetesPlatformComponent('platform', {
      domain: 'example.org',
      pistisHost: 'auth',
      databases: ['loculus'],
      installOperators: false,
      openbaoBootstrapped: true,
      storage: STORAGE,
      backup: BACKUP,
    });
    await settle();
    const cluster = made.find(
      (m) =>
        m.type === 'kubernetes:postgresql.cnpg.io/v1:Cluster' &&
        m.name === 'aether-postgres',
    )!.inputs as {
      spec: {
        postgresql: { parameters: Record<string, string> };
        backup: {
          retentionPolicy: string;
          barmanObjectStore: {
            destinationPath: string;
            endpointURL: string;
            s3Credentials: Record<string, { name: string; key: string }>;
          };
        };
      };
    };
    expect(cluster.spec.postgresql.parameters.archive_timeout).toBe('5min');
    expect(cluster.spec.backup.retentionPolicy).toBe('35d');
    expect(cluster.spec.backup.barmanObjectStore).toMatchObject({
      destinationPath: 's3://aether-backups/prod/postgres',
      endpointURL: 'https://s3.example.net',
      s3Credentials: {
        accessKeyId: { name: 'aether-backup-id', key: 'ACCESS_KEY_ID' },
        secretAccessKey: {
          name: 'aether-backup',
          key: 'BACKUP_SECRET_ACCESS_KEY',
        },
        region: { name: 'aether-backup-id', key: 'REGION' },
      },
    });
    expect(
      made.some(
        (m) => m.type === 'kubernetes:postgresql.cnpg.io/v1:ScheduledBackup',
      ),
    ).toBe(true);
    const job = find('kubernetes:batch/v1:CronJob', 'files-backup').inputs as {
      spec: {
        concurrencyPolicy: string;
        jobTemplate: {
          spec: {
            template: { spec: { containers: { args: string[] }[] } };
          };
        };
      };
    };
    expect(job.spec.concurrencyPolicy).toBe('Forbid');
    const openbaoConfig = find('kubernetes:core/v1:ConfigMap', 'openbao')
      .inputs as { data: { 'config.json': string } };
    expect(openbaoConfig.data['config.json']).toContain('"raft"');
    const snapshots = find('kubernetes:batch/v1:CronJob', 'openbao-snapshot')
      .inputs as {
      spec: {
        jobTemplate: {
          spec: {
            template: {
              spec: {
                serviceAccountName: string;
                initContainers: { args: string[] }[];
                containers: { args: string[] }[];
              };
            };
          };
        };
      };
    };
    const pod = snapshots.spec.jobTemplate.spec.template.spec;
    expect(pod.serviceAccountName).toBe('openbao-snapshot');
    expect(pod.initContainers[0].args[0]).toContain(
      'auth/kubernetes/login role=openbao-snapshot',
    );
    expect(pod.containers[0].args[0]).toContain(
      'backup:aether-backups/prod/openbao',
    );
    expect(
      job.spec.jobTemplate.spec.template.spec.containers[0].args[0],
    ).toContain('rclone sync files:loculus backup:aether-backups/prod/files');

    made = [];
    new KubernetesPlatformComponent('without', {
      domain: 'example.org',
      pistisHost: 'auth',
      databases: ['loculus'],
      installOperators: false,
      openbaoBootstrapped: true,
    });
    await settle();
    expect(
      made.some(
        (m) => m.type === 'kubernetes:postgresql.cnpg.io/v1:ScheduledBackup',
      ),
    ).toBe(false);
  });
});

describe('a Python app', () => {
  it('runs its image’s own command, its secrets from the target', async () => {
    new AetherService('echo', {
      descriptor: zDescriptor.parse({
        service: 'echo',
        kind: 'python-app',
        port: 3017,
        image: 'aether-os/echo',
        replicas: { min: 1, max: 3 },
        resources: { cpu: '500m', memory: '512Mi' },
        pistisClient: { id: 'echo', permissions: ['platform:manage'] },
        calls: ['synaxis'],
        secrets: { PISTIS_CLIENT_SECRET: 'platform/pistis-clients/echo' },
      }),
      uses: ['PISTIS_ISSUER', 'LIVEKIT_URL'],
      platform: { ...KUBERNETES, rooms: { url: 'wss://rooms.example.org' } },
      image: 'ghcr.io/pascalwilbrink/aether-os/echo:sha-1234',
      ports: { synaxis: 3021 },
    });
    await settle();
    const container = (
      find('kubernetes:apps/v1:Deployment').inputs as {
        spec: {
          template: {
            spec: {
              containers: {
                args?: string[];
                env: {
                  name: string;
                  value?: string;
                  valueFrom?: { secretKeyRef: { key: string } };
                }[];
              }[];
            };
          };
        };
      }
    ).spec.template.spec.containers[0];
    expect(container.args).toBeUndefined();
    const env = Object.fromEntries(container.env.map((e) => [e.name, e]));
    expect(env.PISTIS_CLIENT_ID.value).toBe('echo');
    expect(env.SYNAXIS_URL.value).toBe(
      'http://synaxis.aether.svc.cluster.local',
    );
    expect(env.LIVEKIT_URL.value).toBe('wss://rooms.example.org');
    // Not Krepis's own loading: the target's secret, no OpenBao identity.
    expect(env.PISTIS_CLIENT_SECRET.valueFrom?.secretKeyRef.key).toBe(
      'PISTIS_CLIENT_SECRET',
    );
    expect(env.OPENBAO_SECRETS).toBeUndefined();
    expect(made.some((m) => m.type === 'kubernetes:batch/v1:Job')).toBe(false);
  });
});

describe('bus permissions', () => {
  it('cover its own names and what Krepis does with others', () => {
    const { configure, write, read } = busPermissions('polis');
    const matches = (pattern: string, name: string) =>
      new RegExp(pattern).test(name);
    expect(matches(configure, 'polis.events')).toBe(true);
    expect(matches(configure, 'pistis.events')).toBe(true);
    expect(matches(write, 'kairos.commands')).toBe(true);
    expect(matches(write, 'pistis.events')).toBe(false);
    expect(matches(read, 'polis.pistis-events')).toBe(true);
    expect(matches(read, 'agora.queue')).toBe(false);
  });
});
