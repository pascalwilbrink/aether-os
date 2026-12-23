import "server-only";

import { unstable_rethrow } from "next/navigation";

import {
  listDepartments,
  listPersons,
  listProjects,
  listTeams,
} from "@/lib/api/polis";
import type { Owner } from "@/lib/episteme";

/** A list that may be refused or down: empty then, never failing the page. */
const settled = async <T>(promise: Promise<{ items: T[] }>): Promise<T[]> => {
  try {
    return (await promise).items;
  } catch (error) {
    unstable_rethrow(error);
    return [];
  }
};

/** Polis's people, departments, teams and projects, to name stewards, owners and scopes. */
export async function loadDirectory(token: string, organizationId: string) {
  const [persons, departments, teams, projects] = await Promise.all([
    settled(listPersons(token, organizationId)),
    settled(listDepartments(token, organizationId)),
    settled(listTeams(token, organizationId)),
    settled(listProjects(token, organizationId)),
  ]);
  const personNames = new Map(
    persons.map((person) => [person.id, person.name]),
  );
  const userNames = new Map(
    persons
      .filter((person) => person.userId)
      .map((person) => [person.userId as string, person.name]),
  );
  const departmentNames = new Map(departments.map((d) => [d.id, d.name]));
  const teamNames = new Map(teams.map((t) => [t.id, t.name]));
  const projectNames = new Map(projects.map((p) => [p.id, p.name]));
  return {
    persons: persons.map(({ id, name, email, userId }) => ({
      id,
      name,
      email,
      userId,
    })),
    departments: departments
      .filter((d) => d.status === "active")
      .map(({ id, name }) => ({ id, name })),
    teams: teams.map(({ id, name }) => ({ id, name })),
    projects: projects
      .filter((p) => p.status === "active")
      .map(({ id, name }) => ({ id, name })),
    personName: (id: string) => personNames.get(id) ?? "A person",
    /** A Pistis user's name, from the person Polis links to them. */
    userName: (sub: string) => userNames.get(sub),
    /** The signed-in person's own person, if Polis links one. */
    personOfUser: (sub: string) =>
      persons.find((person) => person.userId === sub)?.id,
    ownerName: (owner: Owner) =>
      owner.kind === "organization"
        ? "The organization"
        : owner.kind === "project"
          ? (projectNames.get(owner.id) ?? "A project")
          : (departmentNames.get(owner.id) ?? "A department"),
    scopeName: (scope: { type: string; id: string }) =>
      (scope.type === "department"
        ? departmentNames
        : scope.type === "team"
          ? teamNames
          : projectNames
      ).get(scope.id) ?? `A ${scope.type}`,
  };
}

export type Directory = Awaited<ReturnType<typeof loadDirectory>>;
