import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stringify } from 'yaml';
import type { GlobalConfig } from './config/schemas.js';
import {
  requireOrganization,
  requireProject,
  resolveContext,
  type GlobalFlags,
} from './context.js';

/** A global file, a workspace file (or none) and a working directory below it. */
function setup(global: GlobalConfig, workspace?: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'keramos-context-'));
  const globalConfigPath = join(root, 'config.yaml');
  writeFileSync(globalConfigPath, stringify(global));
  const cwd = join(root, 'repo', 'deep', 'down');
  mkdirSync(cwd, { recursive: true });
  if (workspace)
    writeFileSync(join(root, 'repo', 'keramos.yaml'), stringify(workspace));
  return (flags: GlobalFlags = {}, env: NodeJS.ProcessEnv = {}) =>
    resolveContext({ flags, env, cwd, globalConfigPath });
}

const global: GlobalConfig = {
  currentProfile: 'production',
  profiles: {
    production: {
      domain: 'aether.example.com',
      organization: 'profile-org',
      project: 'profile-project',
      output: 'json',
    },
    staging: {
      domain: 'staging.example.com',
      services: { agora: { url: 'http://localhost:9000/' } },
    },
  },
};

describe('resolving the context', () => {
  it('takes a flag, then the environment, then keramos.yaml, then the profile', () => {
    const resolve = setup(global, {
      organization: 'workspace-org',
      project: 'workspace-project',
    });
    const env = {
      KERAMOS_ORGANIZATION: 'env-org',
      KERAMOS_PROJECT: 'env-project',
    };

    expect(resolve({ organization: 'flag-org' }, env).organization).toEqual({
      value: 'flag-org',
      source: 'flag',
    });
    expect(resolve({}, env).organization).toEqual({
      value: 'env-org',
      source: 'env',
    });
    expect(resolve({}, {}).organization).toEqual({
      value: 'workspace-org',
      source: 'workspace',
    });
    expect(resolve({ project: 'flag-project' }, env).project).toEqual({
      value: 'flag-project',
      source: 'flag',
    });
    expect(resolve({}, { KERAMOS_PROJECT: 'env-project' }).project.source).toBe(
      'env',
    );
    expect(resolve().project).toEqual({
      value: 'workspace-project',
      source: 'workspace',
    });
  });

  it('falls back on the profile, and finds keramos.yaml upwards', () => {
    const withoutWorkspace = setup(global);
    expect(withoutWorkspace().organization).toEqual({
      value: 'profile-org',
      source: 'profile',
    });
    expect(withoutWorkspace().workspacePath).toBeUndefined();

    const partial = setup(global, { project: 'workspace-project' });
    const context = partial();
    expect(context.workspacePath).toMatch(/repo\/keramos\.yaml$/);
    expect(context.organization.source).toBe('profile');
    expect(context.project.source).toBe('workspace');
  });

  it('never guesses: a missing organization or project names the flag', () => {
    const resolve = setup({});
    const context = resolve();
    expect(context.organization).toEqual({
      value: undefined,
      source: undefined,
    });
    expect(() => requireOrganization(context)).toThrow(/No organization/);
    expect(() => requireProject(context)).toThrow(/No project/);
    expect(requireOrganization(resolve({ organization: 'acme' }))).toBe('acme');
  });

  it('chooses the profile by flag, then KERAMOS_PROFILE, then the current one, then local', () => {
    const resolve = setup(global);
    expect(
      resolve({ profile: 'staging' }, { KERAMOS_PROFILE: 'local' }).profileName,
    ).toEqual({
      value: 'staging',
      source: 'flag',
    });
    expect(resolve({}, { KERAMOS_PROFILE: 'staging' }).profileName.source).toBe(
      'env',
    );
    expect(resolve().profileName).toEqual({
      value: 'production',
      source: 'profile',
    });
    expect(setup({})().profileName).toEqual({
      value: 'local',
      source: 'default',
    });
    expect(() => resolve({ profile: 'nope' })).toThrow(/no profile "nope"/);
  });

  it('resolves the output format: flag, environment, profile, text', () => {
    const resolve = setup(global);
    expect(
      resolve({ output: 'text' }, { KERAMOS_OUTPUT: 'json' }).output.value,
    ).toBe('text');
    expect(
      resolve({ profile: 'staging' }, { KERAMOS_OUTPUT: 'json' }).output,
    ).toEqual({ value: 'json', source: 'env' });
    expect(resolve().output).toEqual({ value: 'json', source: 'profile' });
    expect(resolve({ profile: 'staging' }).output).toEqual({
      value: 'text',
      source: 'default',
    });
    expect(() => resolve({}, { KERAMOS_OUTPUT: 'yaml' })).toThrow(
      /KERAMOS_OUTPUT/,
    );
  });

  it("finds each service's URL: an override, the domain's host, or local development", () => {
    const resolve = setup(global);
    expect(resolve().serviceUrl('polis').value).toBe(
      'https://polis.aether.example.com',
    );
    expect(resolve().serviceUrl('pistis').value).toBe(
      'https://auth.aether.example.com',
    );
    const staging = resolve({ profile: 'staging' });
    expect(staging.serviceUrl('agora')).toEqual({
      value: 'http://localhost:9000',
      source: 'profile',
    });
    expect(staging.serviceUrl('seshat').value).toBe(
      'https://seshat.staging.example.com',
    );
    expect(resolve({ profile: 'local' }).serviceUrl('kerykes')).toEqual({
      value: 'http://localhost:3006',
      source: 'default',
    });
    expect(() => resolve().serviceUrl('nowhere')).toThrow(/nowhere/);
  });

  it('refuses an organization that is neither a slug nor an ID, naming where it came from', () => {
    const resolve = setup(global, { organization: 'Not A Slug' });
    expect(() => resolve()).toThrow(/keramos\.yaml/);
    expect(() => setup(global)({}, { KERAMOS_ORGANIZATION: 'a/b' })).toThrow(
      /KERAMOS_ORGANIZATION/,
    );
    expect(
      setup(global)({ organization: '0b6f3a52-6f1c-4c55-8f39-0f1b7c4a9e10' })
        .organization.source,
    ).toBe('flag');
  });
});
