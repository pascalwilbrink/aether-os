/**
 * The departments list: each department with its counts, and searching
 * and filtering it in the browser (an organization has tens of
 * departments, read whole). Tested (`departments.test.ts`).
 */

import { tabFrom } from "@aether-os/harmonia/lists";

export interface DepartmentRow {
  id: string;
  name: string;
  slug: string;
  description: string;
  status: "active" | "archived";
  teams: number;
  people: number;
  projects: number;
}

export type StatusFilter = "all" | "active" | "archived";

export function departmentRows(
  departments: {
    id: string;
    name: string;
    slug: string;
    description: string;
    status: "active" | "archived";
  }[],
  teams: { status: string; departmentIds: string[] }[],
  persons: { departmentIds: string[] }[],
  projects: { status: string; departmentId: string | null }[],
): DepartmentRow[] {
  return departments
    .map((department) => ({
      id: department.id,
      name: department.name,
      slug: department.slug,
      description: department.description,
      status: department.status,
      teams: teams.filter(
        (team) =>
          team.status === "active" &&
          team.departmentIds.includes(department.id),
      ).length,
      people: persons.filter((person) =>
        person.departmentIds.includes(department.id),
      ).length,
      projects: projects.filter(
        (project) =>
          project.status === "active" && project.departmentId === department.id,
      ).length,
    }))
    .sort(
      (a, b) =>
        Number(a.status === "archived") - Number(b.status === "archived") ||
        a.name.localeCompare(b.name),
    );
}

/** Rows matching a search (name, slug, description) and a status. */
export function filterDepartments(
  rows: DepartmentRow[],
  query: string,
  status: StatusFilter,
): DepartmentRow[] {
  const needle = query.trim().toLowerCase();
  return rows.filter(
    (row) =>
      (status === "all" || row.status === status) &&
      (needle === "" ||
        [row.name, row.slug, row.description].some((text) =>
          text.toLowerCase().includes(needle),
        )),
  );
}

// --- A department's page ---

export type DepartmentTab =
  | "overview"
  | "teams"
  | "people"
  | "agents"
  | "projects"
  | "applications"
  | "knowledge";

export const DEPARTMENT_TABS: {
  key: DepartmentTab;
  label: string;
  soon?: boolean;
}[] = [
  { key: "overview", label: "Overview" },
  { key: "teams", label: "Teams" },
  { key: "people", label: "People" },
  { key: "agents", label: "Agents" },
  { key: "projects", label: "Projects" },
  { key: "applications", label: "Applications", soon: true },
  { key: "knowledge", label: "Knowledge" },
];

/** The tab a `?tab=` asks for: one that exists and is built, else the overview. */
export const tabOf = (value: string | string[] | undefined): DepartmentTab =>
  tabFrom(DEPARTMENT_TABS, value);

const count = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

/**
 * "Engineering is part of Aether Systems. It has 38 people across 4 teams,
 * and 6 active projects." From what's in it (active teams and projects).
 */
export function contextOf(
  department: string,
  organization: string,
  people: number,
  teams: number,
  projects: number,
): string {
  const who =
    people === 0
      ? "It has no people yet"
      : `It has ${count(people, "person", "people")}${
          teams > 0
            ? ` across ${count(teams, "team", "teams")}`
            : ", in no team yet"
        }`;
  const work =
    projects === 0
      ? "no active projects"
      : count(projects, "active project", "active projects");
  return `${department} is part of ${organization}. ${who}, and ${work}.`;
}

export interface DepartmentAgent {
  id: string;
  name: string;
  description: string;
  status: "active" | "archived" | "missing";
  published: boolean;
  /** Work in the department the agent is responsible for (not cancelled). */
  open: number;
  done: number;
}

/**
 * The agents working in a department: responsible (in Ergon) for work that
 * is the department's, either marked with it or in one of its projects. The
 * most open work first.
 */
export function departmentAgents(
  departmentId: string,
  projectIds: string[],
  work: {
    projectId: string | null;
    departmentId: string | null;
    status: string;
    responsible: {
      kind: "person" | "team" | "agent" | "council";
      id: string;
    } | null;
  }[],
  agents: {
    id: string;
    name: string;
    description: string;
    status: "active" | "archived";
    latestVersionId: string | null;
  }[],
): DepartmentAgent[] {
  const inDepartment = new Set(projectIds);
  const byId = new Map(agents.map((agent) => [agent.id, agent]));
  const counts = new Map<string, { open: number; done: number }>();
  for (const item of work) {
    if (item.responsible?.kind !== "agent" || item.status === "cancelled")
      continue;
    const ours =
      item.departmentId === departmentId ||
      (item.projectId !== null && inDepartment.has(item.projectId));
    if (!ours) continue;
    const count = counts.get(item.responsible.id) ?? { open: 0, done: 0 };
    if (item.status === "done") count.done += 1;
    else count.open += 1;
    counts.set(item.responsible.id, count);
  }
  return [...counts]
    .map(([id, count]) => {
      const agent = byId.get(id);
      return {
        id,
        name: agent?.name ?? "Unknown agent",
        description: agent?.description ?? "",
        status: agent ? agent.status : ("missing" as const),
        published: agent?.latestVersionId != null,
        ...count,
      };
    })
    .sort((a, b) => b.open - a.open || a.name.localeCompare(b.name));
}
