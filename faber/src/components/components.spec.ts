import * as pulumi from '@pulumi/pulumi';

import { type Descriptor, zDescriptor } from '../descriptor.js';
import { DockerPlatformComponent } from './docker.js';
import { NotDeployableError, serviceEnvironment } from './environment.js';
import { KubernetesPlatformComponent } from './kubernetes.js';
import type { PlatformOutputs } from './model.js';
import { AetherService } from './service.js';
import { busPermissions } from './target.js';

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
    // Secrets only by reference: no value in the Deployment.
    expect(env.PISTIS_CLIENT_SECRET.value).toBeUndefined();
    expect(env.PISTIS_CLIENT_SECRET.valueFrom).toBeDefined();
    expect(JSON.stringify(container.env)).not.toContain('generated-');

    const external = find(
      'kubernetes:external-secrets.io/v1beta1:ExternalSecret',
    ).inputs as { spec: { data: { remoteRef: { key: string } }[] } };
    expect(external.spec.data.map((d) => d.remoteRef.key)).toEqual([
      'platform/pistis-clients/polis',
    ]);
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
    expect(read).toHaveBeenCalledWith('platform/pistis-clients/polis');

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
