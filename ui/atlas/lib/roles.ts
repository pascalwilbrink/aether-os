/**
 * The Roles & permissions page: Polis's read-out of Krepis's fixed role →
 * permission table, grouped by area, with how many hold each organization
 * role. Tested (`roles.test.ts`).
 */

type Scope = "organization" | "project";

interface PermissionLike {
  name: string;
  scope: Scope;
  description: string;
  roles: string[];
  peopleOnly: boolean;
  inSessions: boolean;
}

/** What each area of permissions is about, in the order the page shows them. */
const AREAS: [string, string][] = [
  ["organization", "The organization"],
  ["idp", "Sign-in"],
  ["member", "People and access"],
  ["service-account", "Service accounts"],
  ["project", "Projects"],
  ["project-member", "Project access"],
  ["agent", "Agents"],
  ["council", "Councils"],
  ["task", "Tasks"],
  ["task-template", "Task templates"],
  ["workspace", "Sandboxes"],
  ["automation", "Automations and workflows"],
  ["work", "Work"],
  ["knowledge", "Knowledge"],
  ["file", "Files"],
  ["policy", "Policies"],
  ["evaluator", "Evaluators"],
  ["secret", "Secrets"],
  ["model", "Models"],
  ["repository", "Repositories"],
  ["session", "Sessions"],
  ["audit", "Audit log"],
];

/** `org:read` → organization, `org:knowledge:read` → knowledge, `task:approve` → task. */
export function areaOf(name: string): string {
  const parts = name.split(":");
  if (parts[0] === "org") return parts.length > 2 ? parts[1] : "organization";
  return parts[0];
}

export interface PermissionGroup<P> {
  area: string;
  label: string;
  permissions: P[];
}

/** The permissions of one scope by area, known areas first in their order, the rest by name. */
export function permissionGroups<P extends PermissionLike>(
  permissions: P[],
  scope: Scope,
): PermissionGroup<P>[] {
  const groups = new Map<string, P[]>();
  for (const permission of permissions.filter((p) => p.scope === scope)) {
    const area = areaOf(permission.name);
    groups.set(area, [...(groups.get(area) ?? []), permission]);
  }
  const order = (area: string) => {
    const i = AREAS.findIndex(([key]) => key === area);
    return i === -1 ? AREAS.length : i;
  };
  return [...groups.entries()]
    .sort(([a], [b]) => order(a) - order(b) || a.localeCompare(b))
    .map(([area, list]) => ({
      area,
      label: AREAS.find(([key]) => key === area)?.[1] ?? area,
      permissions: list,
    }));
}

/** How many permissions each role holds in a scope. */
export function permissionCounts(
  permissions: PermissionLike[],
  scope: Scope,
  roles: string[],
): Record<string, number> {
  const scoped = permissions.filter((p) => p.scope === scope);
  return Object.fromEntries(
    roles.map((role) => [
      role,
      scoped.filter((p) => p.roles.includes(role)).length,
    ]),
  );
}

/**
 * How many members hold each organization role, counted by their highest
 * (as Atlas shows them), people and service accounts apart.
 */
export function roleHolders(
  memberships: { subjectType: "user" | "service_account"; roles: string[] }[],
  order: string[],
): Record<string, { people: number; accounts: number }> {
  const counts = Object.fromEntries(
    order.map((role) => [role, { people: 0, accounts: 0 }]),
  );
  for (const membership of memberships) {
    const highest = order.find((role) => membership.roles.includes(role));
    if (!highest) continue;
    if (membership.subjectType === "user") counts[highest].people += 1;
    else counts[highest].accounts += 1;
  }
  return counts;
}
