import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';

import { Inject, Injectable } from '@nestjs/common';

import {
  PolicySetsService,
  PolicySetVersionsService,
} from '@themis/policy-sets';
import {
  OPA_CLI_OPTIONS,
  RegoToolchain,
  versionKey,
  type OpaCliOptions,
} from '@themis/rego';

/** Which versions apply to whom: `data.aether.scopes` in the bundle. */
export interface BundleScopes {
  organizations: Record<string, string[]>;
  projects: Record<string, string[]>;
}

/** Each bundled version's identity: `data.aether.index` in the bundle. */
export type BundleIndex = Record<
  string,
  { organization_id: string; policy_set_id: string; version: number }
>;

export interface BundleState {
  revision: string;
  /** The versions in it. */
  versionIds: string[];
  index: BundleIndex;
  scopes: BundleScopes;
}

/**
 * The platform's one bundle (CLAUDE.md, Decisions): the base policies,
 * every published and deprecated version in its own namespace, and which
 * apply to whom. Its revision is a hash of all that (versions never change
 * once published), so working it out reads only the versions' identities;
 * the bundle itself is built (`opa build`) once per revision and kept.
 */
@Injectable()
export class BundlesService {
  private baseHash?: Promise<string>;
  private built?: { revision: string; bundle: Promise<Buffer> };

  constructor(
    private readonly sets: PolicySetsService,
    private readonly versions: PolicySetVersionsService,
    private readonly rego: RegoToolchain,
    @Inject(OPA_CLI_OPTIONS) private readonly opa: OpaCliOptions,
  ) {}

  async state(): Promise<BundleState> {
    const [sets, headers] = await Promise.all([
      this.sets.scopeStates(),
      this.versions.bundledHeaders(),
    ]);
    const index: BundleIndex = {};
    for (const header of headers) {
      index[versionKey(header.id)] = {
        organization_id: header.organizationId,
        policy_set_id: header.policySetId,
        version: header.version,
      };
    }
    const scopes: BundleScopes = { organizations: {}, projects: {} };
    for (const set of sets) {
      if (set.status !== 'active' || !set.publishedVersionId) {
        continue;
      }
      const key = versionKey(set.publishedVersionId);
      if (!index[key]) {
        continue;
      }
      if (set.scope === 'organization') {
        (scopes.organizations[set.organizationId] ??= []).push(key);
      } else if (set.scope === 'project' && set.projectId) {
        (scopes.projects[set.projectId] ??= []).push(key);
      }
    }
    for (const keys of [
      ...Object.values(scopes.organizations),
      ...Object.values(scopes.projects),
    ]) {
      keys.sort();
    }
    const revision = createHash('sha256')
      .update(JSON.stringify({ base: await this.base(), index, scopes }))
      .digest('hex')
      .slice(0, 32);
    return {
      revision,
      versionIds: headers.map((header) => header.id),
      index,
      scopes,
    };
  }

  /** The bundle for a state, built once per revision. */
  bundle(state: BundleState): Promise<Buffer> {
    if (this.built?.revision !== state.revision) {
      const bundle = this.build(state);
      const built = { revision: state.revision, bundle };
      this.built = built;
      bundle.catch(() => {
        if (this.built === built) {
          this.built = undefined;
        }
      });
    }
    return this.built!.bundle;
  }

  private async build(state: BundleState): Promise<Buffer> {
    const contents = await this.versions.bundledContents(state.versionIds);
    return this.rego.build({
      revision: state.revision,
      versions: contents.map((version) => ({
        key: versionKey(version.id),
        modules: version.modules,
        params: version.params,
      })),
      data: { scopes: state.scopes, index: state.index },
    });
  }

  /** A hash of the base policies' files (read once). */
  private base(): Promise<string> {
    this.baseHash ??= hashDirectory(this.opa.basePolicies);
    return this.baseHash;
  }
}

async function hashDirectory(root: string): Promise<string> {
  const hash = createHash('sha256');
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  const files = entries
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .sort();
  for (const file of files) {
    hash.update(relative(root, file));
    hash.update('\0');
    hash.update(await readFile(file));
    hash.update('\0');
  }
  return hash.digest('hex');
}
