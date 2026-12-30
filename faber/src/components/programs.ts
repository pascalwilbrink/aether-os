import * as pulumi from '@pulumi/pulumi';

import { readDescriptor } from '../descriptor.js';
import type { PistisClientSpec } from './clients.js';
import { findPackage, readWorkspace } from '../workspace.js';
import { DockerPlatformComponent } from './docker.js';
import type { PlatformVariable } from './environment.js';
import { KubernetesPlatformComponent } from './kubernetes.js';
import type {
  PlatformOutputs,
  RoomsSpec,
  StorageSpec,
  BackupSpec,
  TargetName,
} from './model.js';
import { AetherService } from './service.js';

/**
 * A service's program (`deploy/services/<service>/index.ts`): its
 * descriptor from the workspace, the platform's outputs from the platform
 * stack, and one `AetherService`. Stack config (`aether:`):
 * `platformStack` (`<org>/platform/<stack>`), `registry` and `imageTag`.
 */
export async function deployService(options: {
  service: string;
  uses: PlatformVariable[];
  /** Pistis's: every client it serves (`faber generate` lists them). */
  pistisClients?: PistisClientSpec[];
}): Promise<{ url?: string }> {
  const config = new pulumi.Config('aether');
  const workspace = await readWorkspace(process.cwd());
  const descriptorOf = async (service: string) => {
    const descriptor = await readDescriptor(
      findPackage(workspace, service).dir,
    );
    if (!descriptor) {
      throw new Error(`${service} has no faber.yaml (faber init ${service})`);
    }
    return descriptor;
  };
  const descriptor = await descriptorOf(options.service);
  const ports: Record<string, number> = {};
  const apps: Record<string, { host: string; path: string }> = {};
  for (const called of descriptor.calls) {
    const other = await descriptorOf(called);
    if (other.kind === 'next-app' && other.route) {
      apps[called] = other.route;
    } else {
      ports[called] = other.port;
    }
  }

  const platformStack = config.require('platformStack');
  const details = await new pulumi.StackReference(
    platformStack,
  ).getOutputDetails('platform');
  const platform = (details.value ?? details.secretValue) as
    PlatformOutputs | undefined;
  if (!platform) {
    throw new Error(
      `${platformStack} has no output "platform": deploy the platform first (deploy/platform)`,
    );
  }

  const service = new AetherService(options.service, {
    descriptor,
    uses: options.uses,
    platform,
    image: `${config.require('registry')}/${descriptor.image}:${config.require('imageTag')}`,
    ports,
    apps,
    pistisClients: options.pistisClients,
  });
  return { url: service.url };
}

/**
 * The platform's program (`deploy/platform/index.ts`), on the target
 * `faber generate` was told. Stack config (`aether:`): `domain`, and
 * optionally `otlpEndpoint`, `openbaoBootstrapped`; Docker: `tlsEmail`,
 * `openbaoExternalAddr`; Kubernetes: `namespace`, `ingressClass`,
 * `tlsIssuer`, `installOperators`, `postgresInstances`, `postgresStorage`,
 * `postgresImage`, `rabbitmqReplicas`, `openbaoStorage`, `opaReplicas`,
 * `storageSize`, `versions`.
 */
export function deployPlatform(options: {
  target: TargetName;
  pistisHost: string;
  databases: string[];
  /** Themis's port: the platform's OPA pulls its bundle; none: no OPA. */
  themisPort?: number;
  /** The storage for Loculus (Proposal: RustFS); none: no storage. */
  storage?: StorageSpec;
  /** The media server for Synaxis's rooms (Proposal: LiveKit); none: no rooms. */
  rooms?: RoomsSpec;
}): { platform: pulumi.Output<PlatformOutputs> } {
  const config = new pulumi.Config('aether');
  const common = {
    domain: config.require('domain'),
    pistisHost: options.pistisHost,
    themisPort: options.themisPort,
    storage: options.storage,
    rooms: options.rooms,
    otlpEndpoint: config.get('otlpEndpoint'),
    // Where backups go (../../../docs/backups.md); none: no backups.
    backup: config.getObject<BackupSpec>('backup'),
    openbaoBootstrapped: config.getBoolean('openbaoBootstrapped') ?? false,
  };
  if (options.target === 'docker') {
    const platform = new DockerPlatformComponent('platform', {
      ...common,
      tlsEmail: config.get('tlsEmail'),
      openbaoExternalAddr: config.get('openbaoExternalAddr'),
    });
    return { platform: platform.outputs };
  }
  const platform = new KubernetesPlatformComponent('platform', {
    ...common,
    databases: options.databases,
    namespace: config.get('namespace'),
    ingressClass: config.get('ingressClass'),
    tlsIssuer: config.get('tlsIssuer'),
    installOperators: config.getBoolean('installOperators'),
    postgres: {
      instances: config.getNumber('postgresInstances'),
      storage: config.get('postgresStorage'),
      image: config.get('postgresImage'),
    },
    rabbitmq: { replicas: config.getNumber('rabbitmqReplicas') },
    openbao: { storage: config.get('openbaoStorage') },
    opa: { replicas: config.getNumber('opaReplicas') },
    storageSize: config.get('storageSize'),
    versions: config.getObject('versions'),
  });
  return { platform: pulumi.output(platform.outputs) };
}
