import { Command } from 'commander';
import {
  readGlobalConfig,
  updateWorkspaceConfig,
  writeGlobalConfig,
} from '../config/files.js';
import { type Profile, zProfile } from '../config/schemas.js';
import type { Context, Resolved } from '../context.js';
import { CommandFailedError, UsageError } from '../errors.js';
import { table } from '../output.js';
import { findService, SERVICES } from '../services.js';
import { action, type Deps } from './run.js';

const SIMPLE_KEYS = ['domain', 'organization', 'project', 'output'] as const;
const WORKSPACE_KEYS = ['organization', 'project'] as const;
const SERVICE_KEY = /^services\.([a-z]+)\.url$/;
const CREDENTIAL =
  /token|secret|password|passphrase|credential|api[-_]?key|private/i;

type Key = (typeof SIMPLE_KEYS)[number] | `services.${string}.url`;

/** A key `config` reads and writes, or a usage error saying which exist. */
function parseKey(key: string): Key {
  if (CREDENTIAL.test(key)) {
    throw new UsageError(
      `Keramos keeps no credential in its configuration ("${key}").`,
      'Sign in with `keramos account login`, or give a service account key in KERAMOS_API_KEY.',
    );
  }
  if ((SIMPLE_KEYS as readonly string[]).includes(key)) return key as Key;
  const service = SERVICE_KEY.exec(key)?.[1];
  if (service) {
    if (!findService(service)) {
      throw new UsageError(
        `Keramos doesn't know a service "${service}".`,
        `Known: ${SERVICES.map((s) => s.name).join(', ')}.`,
      );
    }
    return key as Key;
  }
  throw new UsageError(
    `Unknown key "${key}".`,
    `Keys: ${SIMPLE_KEYS.join(', ')}, services.<service>.url.`,
  );
}

function resolvedValue(context: Context, key: Key): Resolved<string> {
  const service = SERVICE_KEY.exec(key)?.[1];
  if (service) return context.serviceUrl(service);
  switch (key) {
    case 'domain':
      return context.profile.domain
        ? { value: context.profile.domain, source: 'profile' }
        : { value: undefined, source: undefined };
    case 'organization':
      return context.organization;
    case 'project':
      return context.project;
    default:
      return context.output;
  }
}

function setIn(profile: Profile, key: Key, value: string | undefined): Profile {
  const service = SERVICE_KEY.exec(key)?.[1];
  const next: Profile = { ...profile, services: { ...profile.services } };
  if (service) {
    const services = next.services as Record<
      string,
      { url: string } | undefined
    >;
    if (value === undefined) delete services[service];
    else services[service] = { url: value };
  } else if (value === undefined) {
    delete next[key as keyof Profile];
  } else {
    (next as Record<string, unknown>)[key] = value;
  }
  if (next.services && Object.keys(next.services).length === 0)
    delete next.services;
  const parsed = zProfile.safeParse(next);
  if (!parsed.success) {
    throw new UsageError(
      `${key}: ${parsed.error.issues[0]?.message ?? 'invalid value'}`,
    );
  }
  return parsed.data;
}

const sourceLabel = (context: Context, resolved: Resolved<string>): string => {
  switch (resolved.source) {
    case 'flag':
      return 'flag';
    case 'env':
      return 'environment';
    case 'workspace':
      return context.workspacePath ?? 'keramos.yaml';
    case 'profile':
      return `profile ${context.profileName.value}`;
    case 'default':
      return 'default';
    default:
      return '';
  }
};

export function configCommand(deps: Deps): Command {
  const config = new Command('config').description(
    "Keramos's own configuration (local: changes files on this machine, never the platform)",
  );

  config
    .command('list')
    .description('Show every setting in effect and where it comes from')
    .action(
      action(deps, ({ context, output }) => {
        const keys: Key[] = [
          ...SIMPLE_KEYS,
          ...Object.keys(context.profile.services ?? {}).map(
            (name) => `services.${name}.url` as Key,
          ),
        ];
        const values = [
          {
            key: 'profile',
            value: context.profileName.value,
            source: sourceLabel(context, context.profileName),
          },
          ...keys.map((key) => {
            const resolved = resolvedValue(context, key);
            return {
              key,
              value: resolved.value ?? null,
              source: sourceLabel(context, resolved) || null,
            };
          }),
        ];
        output.result(
          {
            values,
            workspace: context.workspacePath ?? null,
            file: context.globalConfigPath,
          },
          () =>
            [
              table(
                ['KEY', 'VALUE', 'FROM'],
                values.map((entry) => [
                  entry.key,
                  entry.value ?? '-',
                  entry.source ?? '',
                ]),
              ),
              '',
              `Configuration: ${context.globalConfigPath}`,
              `Workspace: ${context.workspacePath ?? 'none (no keramos.yaml here or above)'}`,
            ].join('\n'),
        );
      }),
    );

  config
    .command('get')
    .description('Print one setting in effect (exit code 1 when it is unset)')
    .argument('<key>', `${SIMPLE_KEYS.join(', ')} or services.<service>.url`)
    .action(
      action(deps, ({ context, output }, key = '') => {
        const resolved = resolvedValue(context, parseKey(key));
        if (resolved.value === undefined)
          throw new CommandFailedError(`${key} isn't set.`);
        output.result(
          { key, value: resolved.value, source: resolved.source },
          () => resolved.value ?? '',
        );
      }),
    );

  const write = (unset: boolean) =>
    action(
      deps,
      ({ context, output, options }, rawKey = '', value?: string) => {
        const key = parseKey(rawKey);
        const next = unset ? undefined : value;
        if (options.local) {
          if (!(WORKSPACE_KEYS as readonly string[]).includes(key)) {
            throw new UsageError(
              `keramos.yaml holds only ${WORKSPACE_KEYS.join(' and ')}.`,
            );
          }
          if (!context.workspacePath) {
            throw new UsageError(
              'There is no keramos.yaml here or above.',
              'Run `keramos workspace init` first.',
            );
          }
          try {
            updateWorkspaceConfig(
              context.workspacePath,
              key as (typeof WORKSPACE_KEYS)[number],
              next,
            );
          } catch (error) {
            throw new UsageError(
              `${key}: ${error instanceof Error ? error.message : 'invalid value'}`,
            );
          }
          output.note(
            `${unset ? 'Removed' : 'Set'} ${key} in ${context.workspacePath}.`,
          );
          return;
        }
        const global = readGlobalConfig(context.globalConfigPath);
        const name = context.profileName.value;
        const profile = setIn(global.profiles?.[name] ?? {}, key, next);
        writeGlobalConfig(context.globalConfigPath, {
          ...global,
          profiles: { ...global.profiles, [name]: profile },
        });
        output.note(`${unset ? 'Removed' : 'Set'} ${key} in profile ${name}.`);
      },
    );

  config
    .command('set')
    .description(
      'Set a setting in the current profile, or with --local in keramos.yaml',
    )
    .argument('<key>', `${SIMPLE_KEYS.join(', ')} or services.<service>.url`)
    .argument('<value>')
    .option(
      '--local',
      "write the workspace's keramos.yaml (organization, project)",
    )
    .addHelpText(
      'after',
      '\nExamples:\n  keramos config set domain aether.example.com\n  keramos config set project platform-team --local',
    )
    .action(write(false));

  config
    .command('unset')
    .description(
      'Remove a setting from the current profile, or with --local from keramos.yaml',
    )
    .argument('<key>')
    .option('--local', "change the workspace's keramos.yaml")
    .action(write(true));

  return config;
}
