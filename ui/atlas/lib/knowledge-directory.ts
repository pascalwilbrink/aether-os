import "server-only";

import {
  listDepartments,
  listPersons,
  listProjects,
  listTeams,
} from "./api/polis";
import type { Owner } from "./governance";

/**
 * Polis's people, departments, teams and projects, to name a resource's
 * owner, stewards and scopes, and to choose new ones.
 */
export async function loadKnowledgeDirectory(
  token: string,
  organizationId: string,
) {
  const [persons, departments, teams, projects] = await Promise.all([
    listPersons(token, organizationId),
    listDepartments(token, organizationId),
    listTeams(token, organizationId),
    listProjects(token, organizationId),
  ]);
  const personNames = new Map(persons.map((p) => [p.id, p.name]));
  const userNames = new Map(
    persons.filter((p) => p.userId).map((p) => [p.userId as string, p.name]),
  );
  const names = new Map<string, string>([
    ...departments.map((d) => [`department:${d.id}`, d.name] as const),
    ...teams.map((t) => [`team:${t.id}`, t.name] as const),
    ...projects.map((p) => [`project:${p.id}`, p.name] as const),
  ]);
  const active = <T extends { status: string }>(list: T[]) =>
    list.filter((entry) => entry.status === "active");
  return {
    persons: persons
      .map(({ id, name, email }) => ({ id, name, email }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    departments: active(departments).map(({ id, name }) => ({ id, name })),
    teams: active(teams).map(({ id, name }) => ({ id, name })),
    projects: active(projects).map(({ id, name }) => ({ id, name })),
    personName: (id: string) => personNames.get(id) ?? "Someone no longer here",
    /** A Pistis user's name, from the person Polis links to them. */
    userName: (sub: string) => userNames.get(sub),
    ownerName: (owner: Owner) =>
      owner.kind === "organization"
        ? "The organization"
        : (names.get(`${owner.kind}:${owner.id}`) ?? `A ${owner.kind}`),
    scopeName: (scope: { type: string; id: string }) =>
      names.get(`${scope.type}:${scope.id}`) ?? `A ${scope.type}`,
  };
}

export type KnowledgeDirectory = Awaited<
  ReturnType<typeof loadKnowledgeDirectory>
>;
