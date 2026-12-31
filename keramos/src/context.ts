import {
  readGlobalConfig,
  findWorkspaceFile,
  readWorkspaceConfig,
} from './config/files.js';
import {
  type GlobalConfig,
  LOCAL_PROFILE,
  type Profile,
  type WorkspaceConfig,
  zOutputFormat,
  zReference,
} from './config/schemas.js';
import { UsageError } from './errors.js';
import type { OutputFormat } from './output.js';
import { findService } from './services.js';

/** Where a value came from, in precedence order (CLAUDE.md, Configuration). */
export type Source = 'flag' | 'env' | 'workspace' | 'profile' | 'default';

export interface Resolved<T> {
  readonly value: T | undefined;
  readonly source: Source | undefined;
}

/** The global options every command takes. */
export interface GlobalFlags {
  profile?: string;
  organization?: string;
  project?: string;
  output?: string;
}

export interface ContextInput {
  flags: GlobalFlags;
  env: NodeJS.ProcessEnv;
  cwd: string;
  globalConfigPath: string;
}

/** Who and where a command acts: resolved the same way for every command, never guessed. */
export interface Context {
  readonly globalConfigPath: string;
  readonly globalConfig: GlobalConfig;
  readonly profileName: Resolved<string> & { value: string };
  /** The profile's own settings (empty for the built-in local profile without an entry). */
  readonly profile: Profile;
  readonly workspacePath: string | undefined;
  readonly workspace: WorkspaceConfig;
  readonly organization: Resolved<string>;
  readonly project: Resolved<string>;
  readonly output: Resolved<OutputFormat> & { value: OutputFormat };
  /** A service's base URL: the profile's override, else under its domain, else local development. */
  serviceUrl(service: string): Resolved<string> & { value: string };
}

const nonEmpty = (value: string | undefined) =>
  value && value.trim() ? value.trim() : undefined;

function first<T>(...candidates: [T | undefined, Source][]): Resolved<T> {
  for (const [value, source] of candidates) {
    if (value !== undefined) return { value, source };
  }
  return { value: undefined, source: undefined };
}

function checked(
  name: string,
  resolved: Resolved<string>,
  flag: string,
  variable: string,
): Resolved<string> {
  if (resolved.value === undefined) return resolved;
  const parsed = zReference.safeParse(resolved.value);
  if (!parsed.success) {
    const from =
      resolved.source === 'flag'
        ? flag
        : resolved.source === 'env'
          ? variable
          : resolved.source === 'workspace'
            ? 'keramos.yaml'
            : 'the profile';
    throw new UsageError(
      `The ${name} "${resolved.value}" (from ${from}) isn't a slug or an ID.`,
    );
  }
  return resolved;
}

export function resolveContext(input: ContextInput): Context {
  const { flags, env } = input;
  const globalConfig = readGlobalConfig(input.globalConfigPath);
  const profiles = globalConfig.profiles ?? {};

  const profileName = first<string>(
    [nonEmpty(flags.profile), 'flag'],
    [nonEmpty(env.KERAMOS_PROFILE), 'env'],
    [globalConfig.currentProfile, 'profile'],
    [LOCAL_PROFILE, 'default'],
  ) as Resolved<string> & { value: string };
  const profile = profiles[profileName.value];
  if (!profile && profileName.value !== LOCAL_PROFILE) {
    throw new UsageError(
      `There's no profile "${profileName.value}".`,
      'Run `keramos profile list` to see them, or `keramos profile create`.',
    );
  }
  const settings: Profile = profile ?? {};

  const workspacePath = findWorkspaceFile(input.cwd);
  const workspace = workspacePath ? readWorkspaceConfig(workspacePath) : {};

  const organization = checked(
    'organization',
    first<string>(
      [nonEmpty(flags.organization), 'flag'],
      [nonEmpty(env.KERAMOS_ORGANIZATION), 'env'],
      [workspace.organization, 'workspace'],
      [settings.organization, 'profile'],
    ),
    '--organization',
    'KERAMOS_ORGANIZATION',
  );
  const project = checked(
    'project',
    first<string>(
      [nonEmpty(flags.project), 'flag'],
      [nonEmpty(env.KERAMOS_PROJECT), 'env'],
      [workspace.project, 'workspace'],
      [settings.project, 'profile'],
    ),
    '--project',
    'KERAMOS_PROJECT',
  );

  const output = first<string>(
    [nonEmpty(flags.output), 'flag'],
    [nonEmpty(env.KERAMOS_OUTPUT), 'env'],
    [settings.output, 'profile'],
    ['text', 'default'],
  );
  if (!zOutputFormat.safeParse(output.value).success) {
    const from =
      output.source === 'flag'
        ? '--output'
        : output.source === 'env'
          ? 'KERAMOS_OUTPUT'
          : 'the profile';
    throw new UsageError(
      `The output "${output.value}" (from ${from}) isn't text or json.`,
    );
  }

  return {
    globalConfigPath: input.globalConfigPath,
    globalConfig,
    profileName,
    profile: settings,
    workspacePath,
    workspace,
    organization,
    project,
    output: output as Resolved<OutputFormat> & { value: OutputFormat },
    serviceUrl(name) {
      const service = findService(name);
      if (!service)
        throw new UsageError(`Keramos doesn't know a service "${name}".`);
      const override = settings.services?.[name]?.url;
      if (override)
        return { value: override.replace(/\/+$/, ''), source: 'profile' };
      if (settings.domain)
        return {
          value: `https://${service.host}.${settings.domain}`,
          source: 'profile',
        };
      return { value: `http://localhost:${service.port}`, source: 'default' };
    },
  };
}

/** The organization a command needs, or an error naming how to give one. */
export function requireOrganization(context: Context): string {
  if (context.organization.value) return context.organization.value;
  throw new UsageError(
    'No organization.',
    'Pass `--organization`, or run `keramos organization use`.',
  );
}

/** The project a command needs, or an error naming how to give one. */
export function requireProject(context: Context): string {
  if (context.project.value) return context.project.value;
  throw new UsageError(
    'No project.',
    'Pass `--project`, or run `keramos project use`.',
  );
}
