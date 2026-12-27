/**
 * The teams list: each team with its departments and members, and searching
 * and filtering it in the browser (an organization has tens of teams, read
 * whole). Tested (`teams.test.ts`).
 */

export interface TeamCard {
  id: string;
  name: string;
  slug: string;
  description: string;
  status: "active" | "archived";
  departments: { id: string; name: string }[];
  members: { id: string; name: string }[];
}

/** "all", "none" (in no department), or a department's ID. */
export type DepartmentFilter = string;
export type TeamStatusFilter = "all" | "active" | "archived";

export function teamCards(
  teams: {
    id: string;
    name: string;
    slug: string;
    description: string;
    status: "active" | "archived";
    departmentIds: string[];
  }[],
  /** Each team's members' person IDs. */
  members: Map<string, string[]>,
  persons: { id: string; name: string }[],
  departments: { id: string; name: string }[],
): TeamCard[] {
  const personName = new Map(persons.map((p) => [p.id, p.name]));
  const departmentName = new Map(departments.map((d) => [d.id, d.name]));
  return teams
    .map((team) => ({
      id: team.id,
      name: team.name,
      slug: team.slug,
      description: team.description,
      status: team.status,
      departments: team.departmentIds.flatMap((id) => {
        const name = departmentName.get(id);
        return name ? [{ id, name }] : [];
      }),
      members: (members.get(team.id) ?? [])
        .flatMap((id) => {
          const name = personName.get(id);
          return name ? [{ id, name }] : [];
        })
        .sort((a, b) => a.name.localeCompare(b.name)),
    }))
    .sort(
      (a, b) =>
        Number(a.status === "archived") - Number(b.status === "archived") ||
        a.name.localeCompare(b.name),
    );
}

/** Teams matching a search (name, slug, description, departments, members), a department and a status. */
export function filterTeams(
  cards: TeamCard[],
  query: string,
  department: DepartmentFilter,
  status: TeamStatusFilter,
): TeamCard[] {
  const needle = query.trim().toLowerCase();
  return cards.filter(
    (card) =>
      (status === "all" || card.status === status) &&
      (department === "all" ||
        (department === "none"
          ? card.departments.length === 0
          : card.departments.some((d) => d.id === department))) &&
      (needle === "" ||
        [
          card.name,
          card.slug,
          card.description,
          ...card.departments.map((d) => d.name),
          ...card.members.map((m) => m.name),
        ].some((text) => text.toLowerCase().includes(needle))),
  );
}

/** How many different people are in the active teams, and how many are in none. */
export function teamPeople(cards: TeamCard[], persons: { id: string }[]) {
  const inTeams = new Set(
    cards
      .filter((card) => card.status === "active")
      .flatMap((card) => card.members.map((member) => member.id)),
  );
  return {
    inTeams: inTeams.size,
    withoutTeam: persons.filter((person) => !inTeams.has(person.id)).length,
  };
}

// --- A team's page ---

export type TeamTab =
  | "overview"
  | "members"
  | "agents"
  | "projects"
  | "knowledge";

export const TEAM_TABS: { key: TeamTab; label: string; soon?: boolean }[] = [
  { key: "overview", label: "Overview" },
  { key: "members", label: "Members" },
  { key: "agents", label: "Agents", soon: true },
  { key: "projects", label: "Projects" },
  { key: "knowledge", label: "Knowledge", soon: true },
];

export interface TeamProject {
  id: string;
  name: string;
  /** The team's work in it (not cancelled). */
  total: number;
  done: number;
  open: number;
  blocked: number;
}

/**
 * The projects a team contributes to: those with work assigned to it in
 * Ergon (`teamId`), the most open work first.
 */
export function teamProjects(
  teamId: string,
  projects: {
    id: string;
    name: string;
    work: { teamId: string | null; status: string; blocked: boolean }[];
  }[],
): TeamProject[] {
  return projects
    .map((project) => {
      const work = project.work.filter(
        (item) => item.teamId === teamId && item.status !== "cancelled",
      );
      const done = work.filter((item) => item.status === "done").length;
      return {
        id: project.id,
        name: project.name,
        total: work.length,
        done,
        open: work.length - done,
        blocked: work.filter((item) => item.status !== "done" && item.blocked)
          .length,
      };
    })
    .filter((project) => project.total > 0)
    .sort((a, b) => b.open - a.open || a.name.localeCompare(b.name));
}
