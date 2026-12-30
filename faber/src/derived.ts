import { type Descriptor, pistisClientOf } from './descriptor.js';

/**
 * A variable the deployment sets itself, from the descriptor and the
 * platform, so it's never in `config` or `secrets`.
 */
export interface DerivedVariable {
  name: string;
  /** Where its value comes from, for people reading `faber check`. */
  source: string;
  /**
   * A stand-in `faber check` validates the service's schema with. Null for
   * a value only known at deploy time and in a format Faber can't make up
   * (a token, a JSON list): it's present, but its format isn't checked.
   */
  sample: string | null;
}

/** `<SERVICE>_URL` for a service name (`ergon` → `ERGON_URL`). */
export const urlVariable = (service: string): string =>
  `${service.toUpperCase().replaceAll('-', '_')}_URL`;

/**
 * The variable its Pistis client's id goes in: a NestJS service's
 * `PISTIS_CLIENT_ID`, an app's `<APP>_CLIENT_ID` (`IRIS_CLIENT_ID`).
 */
export const clientIdVariable = (
  descriptor: Pick<Descriptor, 'service' | 'kind'>,
): string =>
  descriptor.kind === 'next-app'
    ? `${descriptor.service.toUpperCase().replaceAll('-', '_')}_CLIENT_ID`
    : 'PISTIS_CLIENT_ID';

/**
 * Every variable the deployment derives for this descriptor, whether or not
 * the service reads it (CLAUDE.md, What `faber init` infers; How it fits).
 */
export function derivedVariables(descriptor: Descriptor): DerivedVariable[] {
  const { service } = descriptor;
  const derived: DerivedVariable[] = [
    { name: 'NODE_ENV', source: 'always production', sample: 'production' },
    {
      name: 'PORT',
      source: 'the descriptor’s port',
      sample: String(descriptor.port),
    },
    {
      name: 'PISTIS_ISSUER',
      source: 'the platform (Pistis’s route)',
      sample: 'https://auth.example.com/oidc',
    },
    {
      name: 'OTEL_EXPORTER_OTLP_ENDPOINT',
      source: 'the platform’s Collector',
      sample: 'http://otel-collector:4318',
    },
    { name: 'LOG_FORMAT', source: 'always json', sample: 'json' },
    {
      name: 'OPA_URL',
      source: 'the platform’s shared OPA',
      sample: 'http://opa:8181',
    },
    {
      name: 'OPENBAO_ADDR',
      source: 'the platform’s OpenBao',
      sample: 'http://openbao:8200',
    },
    {
      name: 'OPENBAO_TOKEN',
      source: 'the platform: a token for the service’s own OpenBao policy',
      sample: null,
    },
    {
      name: 'S3_ENDPOINT',
      source: 'the platform’s storage (RustFS)',
      sample: 'http://rustfs:9000',
    },
    {
      name: 'S3_PUBLIC_ENDPOINT',
      source: 'the platform’s storage, its public route',
      sample: 'https://files.example.com',
    },
    ...[
      ['ERASURE_LEDGER_ENDPOINT', 'https://s3.example.com'],
      ['ERASURE_LEDGER_BUCKET', 'aether-backups'],
      ['ERASURE_LEDGER_PREFIX', 'prod/'],
      ['ERASURE_LEDGER_REGION', 'eu-central-1'],
      ['ERASURE_LEDGER_ACCESS_KEY_ID', 'ledger-key'],
      ['ERASURE_LEDGER_SECRET_ACCESS_KEY', null],
    ].map(([name, sample]): DerivedVariable => ({
      name: name!,
      source:
        'the platform’s backups (aether:backup with ledgerAccessKeyId), the erasure ledger',
      sample,
    })),
    {
      name: 'LIVEKIT_URL',
      source: 'the platform’s rooms (LiveKit), their public route',
      sample: 'wss://rooms.example.com',
    },
  ];
  if (descriptor.kind === 'next-app' && descriptor.route) {
    derived.push({
      name: urlVariable(service),
      source: 'its route',
      sample: `https://${descriptor.route.host}.example.com`,
    });
  }
  if (descriptor.database) {
    derived.push({
      name: 'DATABASE_URL',
      source: `its database (${descriptor.database}) on the platform’s Postgres`,
      sample: `postgres://${service}@postgres:5432/${descriptor.database}`,
    });
  }
  if (descriptor.bus) {
    derived.push({
      name: 'RABBITMQ_URL',
      source: 'its account on the platform’s RabbitMQ',
      sample: `amqp://${service}@rabbitmq:5672`,
    });
  }
  const client = pistisClientOf(descriptor);
  if (client) {
    derived.push({
      name: clientIdVariable(descriptor),
      source: 'its pistisClient',
      sample: client.id,
    });
  }
  if (service === 'pistis') {
    derived.push({
      name: 'PISTIS_CLIENTS',
      source: 'the platform, from every descriptor’s pistisClient',
      sample: null,
    });
  }
  for (const called of descriptor.calls) {
    derived.push({
      name: urlVariable(called),
      source: `calls: ${called} (its address in the deployment)`,
      sample: `http://${called}`,
    });
  }
  return derived;
}

/**
 * Names that hold secrets (`*_SECRET`, `*_PASSWORD`, `*_TOKEN`, `*_KEY`,
 * `*_KEYS`): never in `config`, suggested under `secrets`. Not
 * `ACCESS_TOKEN_TTL_SECONDS` or `GITHUB_APP_SECRET_PATH`: those name a
 * setting about a secret, not one; nor `LIVEKIT_API_KEY` (below).
 */
export const looksSecret = (variable: string): boolean =>
  !NAMES_A_KEY.has(variable) &&
  /(^|_)(SECRET|PASSWORD|TOKEN|KEY|KEYS)$/.test(variable);

/**
 * Names that end like a secret's but name a key, whose secret is another
 * variable: LiveKit's API key (its secret is `LIVEKIT_API_SECRET`).
 */
const NAMES_A_KEY = new Set(['LIVEKIT_API_KEY']);

/**
 * Variables for tests and offline development only (Krepis's
 * `PISTIS_JWKS`: keys to trust instead of Pistis's), never deployed.
 */
export const DEVELOPMENT_ONLY = new Set(['PISTIS_JWKS']);

/**
 * Where `faber init` suggests a secret lives in OpenBao: Pistis clients'
 * secrets where the platform reads them, others under the service.
 */
export function suggestedSecretPath(
  service: string,
  variable: string,
  pistisClient?: string,
): string {
  if (variable === 'PISTIS_CLIENT_SECRET' && pistisClient) {
    return `platform/pistis-clients/${pistisClient}`;
  }
  return `platform/services/${service}/${variable.toLowerCase().replaceAll('_', '-')}`;
}
