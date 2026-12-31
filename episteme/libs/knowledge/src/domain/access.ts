import type { Steward } from './stewardship.js';

/**
 * Who may read a resource (episteme/CLAUDE.md, Security): everyone with
 * its owner's read permission (`organization`), or of those only its
 * stewards and whoever its access list names (`restricted`). Those who may
 * govern it always may.
 */
export interface ResourceAccess {
  mode: 'organization' | 'restricted';
  /** Persons of Polis. */
  persons: string[];
  /** Teams of Polis: their members. */
  teams: string[];
  /** Departments of Polis: the persons in them. */
  departments: string[];
  /** Service accounts of Pistis, by subject. */
  serviceAccounts: string[];
}

export const OPEN_ACCESS: ResourceAccess = {
  mode: 'organization',
  persons: [],
  teams: [],
  departments: [],
  serviceAccounts: [],
};

/** Each ID once, sorted, so equal lists compare equal. */
export function normalizeAccess(
  access: Partial<ResourceAccess> & Pick<ResourceAccess, 'mode'>,
): ResourceAccess {
  const ids = (values: readonly string[] | undefined): string[] =>
    [...new Set(values ?? [])].sort();
  return {
    mode: access.mode,
    persons: ids(access.persons),
    teams: ids(access.teams),
    departments: ids(access.departments),
    serviceAccounts: ids(access.serviceAccounts),
  };
}

/** What a caller is, for matching an audience. */
export interface CallerIdentity {
  sub: string;
  persons: Iterable<string>;
  teams: Iterable<string>;
  departments: Iterable<string>;
}

/**
 * The keys a restricted resource is open to: its access list and its
 * stewards (`person:…`, `team:…`, `department:…`, `account:…`), kept on the
 * resource so lists filter with one array overlap. Empty when it isn't
 * restricted.
 */
export function audienceOf(
  access: ResourceAccess,
  stewards: readonly Steward[],
): string[] {
  if (access.mode !== 'restricted') return [];
  return [
    ...new Set([
      ...access.persons.map((id) => `person:${id}`),
      ...stewards.map((steward) => `person:${steward.personId}`),
      ...access.teams.map((id) => `team:${id}`),
      ...access.departments.map((id) => `department:${id}`),
      ...access.serviceAccounts.map((id) => `account:${id}`),
    ]),
  ].sort();
}

/** The keys a caller matches. */
export function callerKeys(caller: CallerIdentity): string[] {
  return [
    `account:${caller.sub}`,
    ...[...caller.persons].map((id) => `person:${id}`),
    ...[...caller.teams].map((id) => `team:${id}`),
    ...[...caller.departments].map((id) => `department:${id}`),
  ];
}

/** Whether a resource with this audience is open to the caller's keys. */
export function isOpenTo(
  restricted: boolean,
  audience: readonly string[],
  keys: readonly string[],
): boolean {
  if (!restricted) return true;
  const set = new Set(audience);
  return keys.some((key) => set.has(key));
}
