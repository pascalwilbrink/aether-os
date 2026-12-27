/**
 * What the dashboard shows, worked out from Polis's departments, teams,
 * people and projects and Agora's agents and councils (null when Agora
 * didn't answer). Pure, so it's tested (`dashboard.test.ts`); the page loads
 * the data.
 */

interface Dated {
  createdAt: string;
  updatedAt: string;
}
interface Named extends Dated {
  id: string;
  name: string;
}

export interface DashboardInput {
  departments: (Named & { status: string })[];
  teams: (Named & { status: string; departmentIds: string[] })[];
  persons: (Named & { userId: string | null; departmentIds: string[] })[];
  projects: (Named & { status: string; departmentId: string | null })[];
  agents: (Named & { status: string; latestVersionId: string | null })[] | null;
  councils:
    | (Named & { status: string; latestVersionId: string | null })[]
    | null;
}

/** "Good morning" before noon, "Good afternoon" until six, then "Good evening". */
export function greeting(hour: number): string {
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

/** "Alex Morgan" → "Alex". */
export const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;

const isActive = (item: { status: string }) => item.status === "active";

/** Whether a timestamp falls in the same calendar month as `now` (UTC). */
const sameMonth = (iso: string, now: Date) => {
  const date = new Date(iso);
  return (
    date.getUTCFullYear() === now.getUTCFullYear() &&
    date.getUTCMonth() === now.getUTCMonth()
  );
};

export interface Stats {
  people: { count: number; newThisMonth: number; signedUp: number };
  departments: { count: number; archived: number };
  teams: { count: number; withoutDepartment: number };
  projects: { count: number; inDepartments: number };
  agents: { count: number; published: number } | null;
  councils: { count: number; published: number } | null;
}

export function stats(input: DashboardInput, now: Date): Stats {
  const activeProjects = input.projects.filter(isActive);
  const activeTeams = input.teams.filter(isActive);
  const published = (
    items: { status: string; latestVersionId: string | null }[] | null,
  ) => {
    if (items === null) return null;
    const active = items.filter(isActive);
    return {
      count: active.length,
      published: active.filter((item) => item.latestVersionId !== null).length,
    };
  };
  return {
    people: {
      count: input.persons.length,
      newThisMonth: input.persons.filter((p) => sameMonth(p.createdAt, now))
        .length,
      signedUp: input.persons.filter((p) => p.userId !== null).length,
    },
    departments: {
      count: input.departments.filter(isActive).length,
      archived: input.departments.filter((d) => !isActive(d)).length,
    },
    teams: {
      count: activeTeams.length,
      withoutDepartment: activeTeams.filter((t) => t.departmentIds.length === 0)
        .length,
    },
    projects: {
      count: activeProjects.length,
      inDepartments: activeProjects.filter((p) => p.departmentId !== null)
        .length,
    },
    agents: published(input.agents),
    councils: published(input.councils),
  };
}

export interface DepartmentSummary {
  id: string;
  name: string;
  people: number;
  teams: number;
  projects: number;
}

/** The active departments, the largest (by people) first. */
export function structure(input: DashboardInput): DepartmentSummary[] {
  return input.departments
    .filter(isActive)
    .map((department) => ({
      id: department.id,
      name: department.name,
      people: input.persons.filter((p) =>
        p.departmentIds.includes(department.id),
      ).length,
      teams: input.teams.filter(
        (t) => isActive(t) && t.departmentIds.includes(department.id),
      ).length,
      projects: input.projects.filter(
        (p) => isActive(p) && p.departmentId === department.id,
      ).length,
    }))
    .sort((a, b) => b.people - a.people || a.name.localeCompare(b.name));
}

export type Tone = "danger" | "warning" | "info";

export interface AttentionItem {
  key: string;
  tone: Tone;
  title: string;
  /** Where it comes from (the service). */
  source: string;
  detail: string;
  action: string;
  /** Under `/orgs/<id>`, or `iris:` + a path in Iris. */
  href: string;
}

const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

/**
 * What an admin may want to act on, most pressing first: agents without a
 * published version (they can't run), departments with nobody in them,
 * people who haven't signed up (they can't be given access), people and
 * teams in no department.
 */
export function attention(input: DashboardInput): AttentionItem[] {
  const items: AttentionItem[] = [];

  const unpublished = (input.agents ?? []).filter(
    (agent) => isActive(agent) && agent.latestVersionId === null,
  );
  if (unpublished.length > 0) {
    items.push({
      key: "agents-unpublished",
      tone: "danger",
      title: `${plural(unpublished.length, "agent has", "agents have")} no published version`,
      source: "Agora",
      detail: "They can't run until a version is published",
      action: "Publish",
      href: "/agents",
    });
  }

  const emptyDepartments = input.departments.filter(
    (department) =>
      isActive(department) &&
      !input.persons.some((p) => p.departmentIds.includes(department.id)),
  );
  if (emptyDepartments.length > 0) {
    items.push({
      key: "departments-empty",
      tone: "warning",
      title: `${plural(emptyDepartments.length, "department has", "departments have")} no people`,
      source: "Polis",
      detail: emptyDepartments
        .map((d) => d.name)
        .slice(0, 3)
        .join(", "),
      action: "Review",
      href: "/departments",
    });
  }

  const notSignedUp = input.persons.filter((p) => p.userId === null);
  if (notSignedUp.length > 0) {
    items.push({
      key: "people-not-signed-up",
      tone: "info",
      title: `${plural(notSignedUp.length, "person hasn't", "people haven't")} signed up`,
      source: "Polis · Pistis",
      detail: "Access can be given once they sign up",
      action: "View",
      href: "/people",
    });
  }

  const unplaced = input.persons.filter((p) => p.departmentIds.length === 0);
  if (unplaced.length > 0) {
    items.push({
      key: "people-without-department",
      tone: "info",
      title: `${plural(unplaced.length, "person isn't", "people aren't")} in a department`,
      source: "Polis",
      detail: unplaced
        .map((p) => p.name)
        .slice(0, 3)
        .join(", "),
      action: "Assign",
      href: "/people",
    });
  }

  const loneTeams = input.teams.filter(
    (t) => isActive(t) && t.departmentIds.length === 0,
  );
  if (loneTeams.length > 0) {
    items.push({
      key: "teams-without-department",
      tone: "info",
      title: `${plural(loneTeams.length, "team isn't", "teams aren't")} in a department`,
      source: "Polis",
      detail: loneTeams
        .map((t) => t.name)
        .slice(0, 3)
        .join(", "),
      action: "Assign",
      href: "/teams",
    });
  }

  return items;
}

export type ActivityKind =
  | "agent"
  | "council"
  | "department"
  | "team"
  | "person"
  | "project";

export interface ActivityItem {
  key: string;
  kind: ActivityKind;
  title: string;
  at: string;
  /** Under `/orgs/<id>`, or `iris:` + a path in Iris. */
  href: string;
}

const KIND_LABEL: Record<ActivityKind, string> = {
  agent: "Agent",
  council: "Council",
  department: "Department",
  team: "Team",
  person: "Person",
  project: "Project",
};

/** The latest changes (created or updated), newest first. */
export function activity(input: DashboardInput, limit = 6): ActivityItem[] {
  const entries: ActivityItem[] = [];
  const add = (
    kind: ActivityKind,
    items: Named[] | null,
    href: (id: string) => string,
  ) => {
    for (const item of items ?? []) {
      const updated =
        Date.parse(item.updatedAt) - Date.parse(item.createdAt) > 1000;
      entries.push({
        key: `${kind}-${item.id}`,
        kind,
        title: `${KIND_LABEL[kind]} ${item.name} ${updated ? "updated" : "created"}`,
        at: updated ? item.updatedAt : item.createdAt,
        href: href(item.id),
      });
    }
  };
  add("agent", input.agents, (id) => `/agents/${id}`);
  add("council", input.councils, (id) => `/councils/${id}`);
  add("department", input.departments, (id) => `/departments/${id}`);
  add("team", input.teams, (id) => `/teams/${id}`);
  add("person", input.persons, (id) => `/people/${id}`);
  add("project", input.projects, (id) => `/projects/${id}`);
  return entries
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .slice(0, limit);
}

/** "just now", "5 minutes ago", "3 hours ago", "2 days ago", or the date. */
export function timeAgo(iso: string, now: Date): string {
  const seconds = Math.max(0, (now.getTime() - Date.parse(iso)) / 1000);
  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${plural(minutes, "minute", "minutes")} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${plural(hours, "hour", "hours")} ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${plural(days, "day", "days")} ago`;
  return new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}
