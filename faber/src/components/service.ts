import * as pulumi from '@pulumi/pulumi';

import type { Descriptor } from '../descriptor.js';
import {
  DockerServiceTarget,
  openbaoReader,
  type SecretReader,
} from './docker.js';
import {
  needsOpenBao,
  NotDeployableError,
  type PlatformVariable,
  type ServiceParts,
  serviceEnvironment,
} from './environment.js';
import { appUrl, type PistisClientSpec } from './clients.js';
import { KubernetesServiceTarget } from './kubernetes.js';
import type { PlatformOutputs, WorkloadSpec } from './model.js';
import type { ServiceTarget } from './target.js';

export interface AetherServiceArgs {
  descriptor: Descriptor;
  /** The platform's variables the service reads (`faber generate` lists them). */
  uses: readonly PlatformVariable[];
  platform: PlatformOutputs;
  /** The image with its registry and tag. */
  image: string;
  /** The ports of the services it calls (the Docker target addresses them by port). */
  ports: Record<string, number>;
  /** The routes of the apps it calls: their public address, a link to them. */
  apps?: Record<string, { host: string; path: string }>;
  /** Pistis's: every client it serves (`faber generate` lists them). */
  pistisClients?: readonly PistisClientSpec[];
  /** How the Docker target reads secrets (default: OpenBao, with BAO_TOKEN). */
  readSecret?: SecretReader;
}

/** The target the platform was deployed with, for one service. */
export function serviceTarget(
  platform: PlatformOutputs,
  parent: pulumi.Resource,
  ports: Record<string, number>,
  readSecret?: SecretReader,
): ServiceTarget {
  switch (platform.target) {
    case 'docker':
      return new DockerServiceTarget(
        platform,
        parent,
        ports,
        readSecret ?? openbaoReader(platform.docker!.openbaoExternalAddr),
      );
    case 'kubernetes':
      return new KubernetesServiceTarget(platform, parent);
  }
}

/**
 * One service or app (CLAUDE.md, Components and targets): its route, its
 * database, bus account and secrets, its environment, its migrations, then
 * its workload, on the platform's target.
 */
export class AetherService extends pulumi.ComponentResource {
  /** Its public URL, if it has a route. */
  readonly url?: string;

  constructor(
    name: string,
    args: AetherServiceArgs,
    opts?: pulumi.ComponentResourceOptions,
  ) {
    super('aether-os:faber:AetherService', name, {}, opts);
    const { descriptor, platform } = args;
    const { service } = descriptor;
    // Before making anything: it can't start without its secrets.
    if (needsOpenBao(descriptor, args.uses) && !platform.openbaoBootstrapped) {
      throw new NotDeployableError(
        `${service} loads secrets from OpenBao: bootstrap OpenBao first (deploy/platform/BOOTSTRAP.md)`,
      );
    }
    const target = serviceTarget(platform, this, args.ports, args.readSecret);

    const apps = args.apps ?? {};
    const parts: ServiceParts = {
      serviceUrl: (called) =>
        apps[called]
          ? appUrl(platform.scheme, platform.domain, apps[called])
          : target.serviceUrl(called),
      pistisClients: args.pistisClients,
    };
    if (descriptor.route) {
      this.url = target.route({
        service,
        port: descriptor.port,
        host: descriptor.route.host,
        path: descriptor.route.path,
      });
      parts.url = appUrl(platform.scheme, platform.domain, descriptor.route);
    }
    if (descriptor.database) {
      parts.databaseSecret = target.database(service, descriptor.database);
    }
    if (descriptor.bus) {
      parts.busSecret = target.busAccount(service);
    }
    if (descriptor.kind !== 'nest-service') {
      if (Object.keys(descriptor.secrets).length) {
        parts.secretsSecret = target.secrets(service, descriptor.secrets);
      }
    } else if (needsOpenBao(descriptor, args.uses)) {
      parts.openbaoIdentity = target.openbaoIdentity(service);
    }

    const spec: WorkloadSpec = {
      service,
      kind: descriptor.kind,
      image: args.image,
      port: descriptor.port,
      replicas: descriptor.replicas,
      resources: descriptor.resources,
      env: serviceEnvironment(descriptor, args.uses, platform, parts),
    };
    const after = descriptor.database ? [target.migrationJob(spec)] : [];
    target.workload(spec, { public: Boolean(descriptor.route), after });
    this.registerOutputs({ url: this.url });
  }
}
