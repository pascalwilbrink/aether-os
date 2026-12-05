import { readFile } from 'node:fs/promises';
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
 * `<service>/faber.yaml` (CLAUDE.md, The descriptor): what Faber can't infer
 * about a service's deployment, and what a person decided. Strict: an
 * unknown key is a mistake, not an extension.
 */
export const zDescriptor = z.strictObject({
  service: name,
  kind: z.enum(['nest-service', 'next-app']),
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
  /** Its own Pistis client (client credentials). */
  pistisClient: name.optional(),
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
});

export type Descriptor = z.infer<typeof zDescriptor>;

export class DescriptorError extends Error {}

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

/** `config` and `secrets` sorted by name, so output doesn't depend on order. */
function sortRecords(key: string, value: unknown): unknown {
  if ((key === 'config' || key === 'secrets') && value) {
    return Object.fromEntries(
      Object.entries(value).sort(([a], [b]) => a.localeCompare(b)),
    );
  }
  return value;
}
