import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { parse, stringify } from 'yaml';
import { z } from 'zod';

/** The file next to a service's `package.json`. */
export const DESCRIPTOR_FILE = 'faber.yaml';

const name = z
  .string()
  .regex(/^[a-z][a-z0-9-]*$/, 'lowercase letters, digits and dashes');

/** An environment variable's name. */
const variable = z
  .string()
  .regex(/^[A-Z][A-Z0-9_]*$/, 'an environment variable');

/** A path in OpenBao's KV engine, never a value. */
export const zSecretPath = z
  .string()
  .regex(
    /^[a-z0-9][a-z0-9_-]*(\/[a-z0-9][a-z0-9_-]*)+$/,
    'an OpenBao path such as platform/services/polis/smtp-url (never a value)',
  );

/**
 * The platform permissions a service's Pistis client may ask for (Krepis's
 * `PLATFORM_PERMISSIONS`; Pistis's `PISTIS_CLIENTS` accepts the same).
 */
export const PLATFORM_PERMISSIONS = [
  'platform:read',
  'platform:manage',
  'model:invoke',
  'files:manage',
] as const;

/** What a platform service's client may exchange tokens for (Pistis). */
export const TOKEN_EXCHANGES = [
  'task-token',
  'session-token',
  'automation-token',
] as const;

/**
 * A Pistis client: its id alone (a service's: `platform:read`; an app's: a
 * public client), or with what it may do beyond that.
 */
const zPistisClient = z.union([
  name,
  z.strictObject({
    id: name,
    /** Default: platform:read. */
    permissions: z.array(z.enum(PLATFORM_PERMISSIONS)).min(1).optional(),
    tokenExchange: z.array(z.enum(TOKEN_EXCHANGES)).min(1).optional(),
  }),
]);

/** Why an image needs something: written above it in the Dockerfile. */
const why = z.string().min(1);

/**
 * What a service's image adds to the template (`faber image`), each with
 * the reason it's there.
 */
export const zBuild = z.strictObject({
  /** Lines for the Dockerfile's header: how to run the image, caveats. */
  notes: z.array(z.string().min(1)).default([]),
  /** Debian packages in the runtime image: name → why. */
  packages: z
    .record(z.string().regex(/^[a-z0-9][a-z0-9.+-]*$/, 'a Debian package'), why)
    .default({}),
  /** The service's own directories, copied beside `dist/`: path → why. */
  files: z
    .record(
      z
        .string()
        .regex(
          /^[a-z0-9][a-z0-9._-]*(\/[a-z0-9][a-z0-9._-]*)*$/,
          'a directory of the service, such as policies',
        ),
      why,
    )
    .default({}),
  /** Binaries copied from another image to /usr/local/bin/<name>. */
  tools: z
    .record(
      name,
      z.strictObject({
        /** The image, without its tag: openpolicyagent/opa. */
        image: z
          .string()
          .regex(/^[a-z0-9][a-z0-9./_-]*$/, 'an image name without a tag'),
        /** Its version: the `<NAME>_VERSION` build argument's default. */
        version: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/),
        /** A tag suffix after the version (`static`: 1.4.2-static). */
        variant: z
          .string()
          .regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/)
          .optional(),
        /** The binary's path in that image. */
        path: z.string().regex(/^\/\S+$/, 'an absolute path'),
        why,
      }),
    )
    .default({}),
});

export type Build = z.infer<typeof zBuild>;

/**
 * `<service>/faber.yaml` (CLAUDE.md, The descriptor): what Faber can't infer
 * about a service's deployment, and what a person decided. Strict: an
 * unknown key is a mistake, not an extension.
 */
export const zDescriptor = z.strictObject({
  service: name,
  kind: z.enum(['nest-service', 'next-app', 'python-app']),
  port: z.number().int().min(1).max(65535),
  /** The image's name; the registry comes from the stack. */
  image: z.string().min(1),
  replicas: z
    .strictObject({
      min: z.number().int().min(1),
      max: z.number().int().min(1),
    })
    .refine((replicas) => replicas.max >= replicas.min, {
      message: 'max must be at least min',
    }),
  resources: z.strictObject({
    cpu: z.string().regex(/^\d+(\.\d+)?m?$/, 'CPU such as 250m or 1'),
    memory: z.string().regex(/^\d+(Mi|Gi)$/, 'memory such as 512Mi or 1Gi'),
  }),
  /** Its own Postgres database (the name `infra/postgres/init/` gives it). */
  database: name.optional(),
  /** A RabbitMQ account limited to its own exchanges and queues. */
  bus: z.boolean().default(false),
  /**
   * Its own Pistis client: a service's (client credentials, its secret at
   * `secrets.PISTIS_CLIENT_SECRET`), an app's (public, code flow, redirect
   * URIs from its route). Every one is in Pistis's `PISTIS_CLIENTS`.
   */
  pistisClient: zPistisClient.optional(),
  /** Services it calls: their URLs become `<SERVICE>_URL`. */
  calls: z.array(name).default([]),
  /** Its public route; none for an internal service. */
  route: z
    .strictObject({
      host: name,
      path: z.string().regex(/^\//, 'starts with /').default('/'),
    })
    .optional(),
  /** Non-secret variables the stack can't derive, as strings. */
  config: z.record(variable, z.string()).default({}),
  /** Secret variables, each an OpenBao path. */
  secrets: z.record(variable, zSecretPath).default({}),
  /** What its image adds to the template (`faber image`); none: nothing. */
  build: zBuild.optional(),
});

export type Descriptor = z.infer<typeof zDescriptor>;

/** A descriptor's Pistis client, its defaults filled in. */
export interface PistisClient {
  id: string;
  permissions: (typeof PLATFORM_PERMISSIONS)[number][];
  tokenExchange: (typeof TOKEN_EXCHANGES)[number][];
}

/** The descriptor's Pistis client, if it has one. */
export function pistisClientOf(
  descriptor: Pick<Descriptor, 'pistisClient'>,
): PistisClient | undefined {
  const client = descriptor.pistisClient;
  if (client === undefined) return undefined;
  if (typeof client === 'string') {
    return { id: client, permissions: ['platform:read'], tokenExchange: [] };
  }
  return {
    id: client.id,
    permissions: client.permissions ?? ['platform:read'],
    tokenExchange: client.tokenExchange ?? [],
  };
}

export class DescriptorError extends Error {}

/** Where mobile apps' descriptors are: `apps/<app>/faber.yaml`. */
export const MOBILE_APPS_DIR = 'apps';

/** The path of the App Link a mobile app signs in through, on its app's host. */
export const APP_LINK_CALLBACK_PATH = '/app/oauth/callback';

/**
 * `apps/<app>/faber.yaml` for a mobile app (`kind: mobile-app`,
 * `../docs/push.md`, Signing in): it deploys nothing, so all Faber needs is
 * its Pistis client, a public native one. Its redirect URI is an Android
 * App Link on the web app that serves its `assetlinks.json` (`appLinks`,
 * Iris): `<that app's URL>/app/oauth/callback`; `redirectScheme` adds a
 * custom scheme's (`<scheme>:/oauth/callback`), for builds without verified
 * links. Strict, like a service's.
 */
export const zMobileAppDescriptor = z.strictObject({
  service: name,
  kind: z.literal('mobile-app'),
  pistisClient: name,
  /** The web app (a `next-app` with a route) whose host verifies its links. */
  appLinks: name,
  /** A reverse-domain custom scheme, `dev.aetheros.app`. */
  redirectScheme: z
    .string()
    .regex(
      /^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$/,
      'a reverse-domain scheme such as dev.aetheros.app',
    )
    .optional(),
});

export type MobileAppDescriptor = z.infer<typeof zMobileAppDescriptor>;

/**
 * Every mobile app's descriptor under `apps/`, in name order; a directory
 * without one is skipped, an invalid one is an error.
 */
export async function readMobileApps(
  root: string,
): Promise<MobileAppDescriptor[]> {
  let entries: string[];
  try {
    entries = (
      await readdir(join(root, MOBILE_APPS_DIR), { withFileTypes: true })
    )
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
  const apps: MobileAppDescriptor[] = [];
  for (const dir of entries) {
    const file = join(root, MOBILE_APPS_DIR, dir, DESCRIPTOR_FILE);
    let text: string;
    try {
      text = await readFile(file, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
      throw error;
    }
    const result = zMobileAppDescriptor.safeParse(parse(text));
    if (!result.success) {
      const problems = result.error.issues.map(
        (issue) => `  ${issue.path.join('.') || '(file)'}: ${issue.message}`,
      );
      throw new DescriptorError(
        `${join(MOBILE_APPS_DIR, dir, DESCRIPTOR_FILE)} isn't a valid mobile app descriptor:\n${problems.join('\n')}`,
      );
    }
    if (result.data.service !== dir) {
      throw new DescriptorError(
        `${join(MOBILE_APPS_DIR, dir, DESCRIPTOR_FILE)}: service is ${result.data.service}, but its directory is ${dir}`,
      );
    }
    apps.push(result.data);
  }
  return apps;
}

/** Reads and validates a service's descriptor; null when it has none. */
export async function readDescriptor(dir: string): Promise<Descriptor | null> {
  let text: string;
  try {
    text = await readFile(join(dir, DESCRIPTOR_FILE), 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return null;
    }
    throw error;
  }
  const result = zDescriptor.safeParse(parse(text));
  if (!result.success) {
    const problems = result.error.issues.map(
      (issue) => `  ${issue.path.join('.') || '(file)'}: ${issue.message}`,
    );
    throw new DescriptorError(
      `${join(dir, DESCRIPTOR_FILE)} isn't a valid descriptor:\n${problems.join('\n')}`,
    );
  }
  return result.data;
}

/**
 * The descriptor as YAML, keys in the schema's order (deterministic), with
 * a header and the notes `faber init` adds for the person who edits it.
 */
export function renderDescriptor(
  descriptor: Descriptor,
  notes: string[] = [],
): string {
  const ordered: Record<string, unknown> = {};
  for (const key of Object.keys(zDescriptor.shape)) {
    const value = descriptor[key as keyof Descriptor];
    const empty =
      value === undefined ||
      (Array.isArray(value) && value.length === 0) ||
      (typeof value === 'object' &&
        !Array.isArray(value) &&
        Object.keys(value).length === 0);
    if (!empty || key === 'bus') {
      ordered[key] = sortRecords(key, value);
    }
  }
  const header = [
    `# ${descriptor.service}'s deployment (../faber/CLAUDE.md, The descriptor).`,
    `# Written by \`faber init ${descriptor.service}\`, then edited by people; \`faber check\` validates it.`,
    '# No secret values here: secrets are OpenBao paths.',
  ];
  const footer = notes.length ? ['', ...notes.map((note) => `# ${note}`)] : [];
  return `${[...header, stringify(ordered, { lineWidth: 0 }).trimEnd(), ...footer].join('\n')}\n`;
}

/**
 * `config` and `secrets` sorted by name, so output doesn't depend on order;
 * `build` without its empty parts.
 */
function sortRecords(key: string, value: unknown): unknown {
  if (key === 'build' && value) {
    return Object.fromEntries(
      Object.entries(value).filter(([, part]) =>
        Array.isArray(part) ? part.length : Object.keys(part).length,
      ),
    );
  }
  if ((key === 'config' || key === 'secrets') && value) {
    return Object.fromEntries(
      Object.entries(value).sort(([a], [b]) => a.localeCompare(b)),
    );
  }
  return value;
}
