/**
 * The projects list: each project's progress and health from its work items
 * in Ergon (null when Ergon didn't answer), who has a role in it (Polis), and
 * searching and filtering it in the browser. Tested (`projects.test.ts`).
 */

interface WorkItemLike {
  status:
    | "backlog"
    | "todo"
    | "in_progress"
    | "in_review"
    | "done"
    | "cancelled";
  blocked: boolean;
  dueAt: string | null;
  teamId: string | null;
}

export interface Progress {
  /** Work items not cancelled. */
  total: number;
  done: number;
  /** Being worked on (in progress or in review). */
  active: number;
  blocked: number;
  overdue: number;
  /** The earliest due date of the open work, if any. */
  nextDue: string | null;
  /** Done of total, 0–100; null without work. */
  percent: number | null;
  teamIds: string[];
}

const OPEN = new Set(["backlog", "todo", "in_progress", "in_review"]);

export function progressOf(items: WorkItemLike[], now: Date): Progress {
  const counted = items.filter((item) => item.status !== "cancelled");
  const open = counted.filter((item) => OPEN.has(item.status));
  const done = counted.filter((item) => item.status === "done").length;
  const dues = open
    .map((item) => item.dueAt)
    .filter((due): due is string => due !== null)
    .sort((a, b) => Date.parse(a) - Date.parse(b));
  return {
    total: counted.length,
    done,
    active: open.filter(
      (i) => i.status === "in_progress" || i.status === "in_review",
    ).length,
    blocked: open.filter((i) => i.blocked).length,
    overdue: dues.filter((due) => Date.parse(due) < now.getTime()).length,
    nextDue: dues[0] ?? null,
    percent:
      counted.length === 0 ? null : Math.round((done / counted.length) * 100),
    teamIds: [
      ...new Set(items.flatMap((item) => (item.teamId ? [item.teamId] : []))),
    ],
  };
}

export type Health =
  | "on_track"
  | "at_risk"
  | "not_started"
  | "completed"
  | "archived"
  | "unknown";

export const HEALTH_LABEL: Record<Health, string> = {
  on_track: "On track",
  at_risk: "At risk",
  not_started: "Not started",
  completed: "Completed",
  archived: "Archived",
  unknown: "Unknown",
};

/**
 * At risk: blocked or overdue work. Not started: no work yet, or none
 * begun. Completed: all of it done. Unknown: Ergon didn't answer.
 */
export function healthOf(status: string, progress: Progress | null): Health {
  if (status === "archived") return "archived";
  if (progress === null) return "unknown";
  if (progress.total === 0) return "not_started";
  if (progress.done === progress.total) return "completed";
  if (progress.blocked > 0 || progress.overdue > 0) return "at_risk";
  if (progress.done === 0 && progress.active === 0) return "not_started";
  return "on_track";
}

export interface ProjectCard {
  id: string;
  name: string;
  slug: string;
  description: string;
  department: { id: string; name: string } | null;
  health: Health;
  progress: Progress | null;
  /** People with a role in it, by name. */
  people: { id: string; name: string }[];
  serviceAccounts: number;
}

export type HealthFilter = Health | "all" | "open";

/** Projects matching a search (name, slug, description, department, people), a health and a department ("all", "none" or an ID). */
export function filterProjects(
  cards: ProjectCard[],
  query: string,
  health: HealthFilter,
  department: string,
): ProjectCard[] {
  const needle = query.trim().toLowerCase();
  return cards.filter(
    (card) =>
      (health === "all" ||
        (health === "open"
          ? card.health !== "archived"
          : card.health === health)) &&
      (department === "all" ||
        (department === "none"
          ? card.department === null
          : card.department?.id === department)) &&
      (needle === "" ||
        [
          card.name,
          card.slug,
          card.description,
          card.department?.name ?? "",
          ...card.people.map((p) => p.name),
        ].some((text) => text.toLowerCase().includes(needle))),
  );
}

/** Totals over the projects that aren't archived. */
export function projectTotals(cards: ProjectCard[]) {
  const open = cards.filter((card) => card.health !== "archived");
  const known = open.filter((card) => card.progress !== null);
  const withWork = known.filter((card) => card.progress!.percent !== null);
  return {
    projects: open.length,
    inProgress: open.filter(
      (card) => card.health === "on_track" || card.health === "at_risk",
    ).length,
    atRisk: open.filter((card) => card.health === "at_risk").length,
    teams: new Set(known.flatMap((card) => card.progress!.teamIds)).size,
    /** Null when no project has work (or Ergon didn't answer). */
    averagePercent:
      withWork.length === 0
        ? null
        : Math.round(
            withWork.reduce((sum, card) => sum + card.progress!.percent!, 0) /
              withWork.length,
          ),
    ergonAnswered: known.length === open.length,
  };
}

// --- A project's page ---

export type ProjectTab =
  | "overview"
  | "access"
  | "teams"
  | "agents"
  | "activity";

export const PROJECT_TABS: {
  key: ProjectTab;
  label: string;
  soon?: boolean;
}[] = [
  { key: "overview", label: "Overview" },
  { key: "access", label: "Access" },
  { key: "teams", label: "Teams" },
  { key: "agents", label: "Agents", soon: true },
  { key: "activity", label: "Activity" },
];

type WorkStatus = WorkItemLike["status"];

export const STATUS_LABEL: Record<WorkStatus, string> = {
  backlog: "Backlog",
  todo: "To do",
  in_progress: "In progress",
  in_review: "In review",
  done: "Done",
  cancelled: "Cancelled",
};

interface DatedWork extends WorkItemLike {
  id: string;
  title: string;
  startedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** How many work items are in each status (cancelled left out). */
export function statusCounts(
  items: WorkItemLike[],
): { status: WorkStatus; count: number }[] {
  return (["backlog", "todo", "in_progress", "in_review", "done"] as const).map(
    (status) => ({
      status,
      count: items.filter((item) => item.status === status).length,
    }),
  );
}

/** When work began (the first started item, else the first item), and the latest due date of open work. */
export function timeline(items: DatedWork[]): {
  start: string | null;
  target: string | null;
} {
  const earliest = (dates: string[]) =>
    dates.sort((a, b) => Date.parse(a) - Date.parse(b))[0] ?? null;
  const started = items.flatMap((item) =>
    item.startedAt ? [item.startedAt] : [],
  );
  const dues = items
    .filter((item) => OPEN.has(item.status))
    .flatMap((item) => (item.dueAt ? [item.dueAt] : []))
    .sort((a, b) => Date.parse(b) - Date.parse(a));
  return {
    start:
      started.length > 0
        ? earliest(started)
        : earliest(items.map((item) => item.createdAt)),
    target: dues[0] ?? null,
  };
}

/** The teams with work in the project, the most open first, with their counts. */
export function workByTeam(
  items: WorkItemLike[],
  teams: { id: string; name: string }[],
): { id: string; name: string; open: number; done: number }[] {
  const teamName = new Map(teams.map((team) => [team.id, team.name]));
  const counts = new Map<string, { open: number; done: number }>();
  for (const item of items) {
    if (!item.teamId || item.status === "cancelled") continue;
    const count = counts.get(item.teamId) ?? { open: 0, done: 0 };
    if (item.status === "done") count.done += 1;
    else count.open += 1;
    counts.set(item.teamId, count);
  }
  return [...counts]
    .map(([id, count]) => ({
      id,
      name: teamName.get(id) ?? "Unknown team",
      ...count,
    }))
    .sort((a, b) => b.open - a.open || a.name.localeCompare(b.name));
}

/** The most recently changed work items. */
export function recentWork<T extends { updatedAt: string }>(
  items: T[],
  limit = 20,
): T[] {
  return [...items]
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
    .slice(0, limit);
}

const n = (count: number, one: string, many: string) =>
  `${count} ${count === 1 ? one : many}`;

/** The headline and the reason behind a project's health. */
export function healthSummary(
  health: Health,
  progress: Progress | null,
  teams: number,
): { title: string; detail: string } {
  switch (health) {
    case "archived":
      return {
        title: "Project is archived",
        detail: "Its work and roles no longer change.",
      };
    case "unknown":
      return {
        title: "Progress unknown",
        detail:
          "Ergon, which holds the project's work, can't be reached right now.",
      };
    case "not_started":
      return {
        title: "Not started",
        detail:
          progress && progress.total > 0
            ? `${n(progress.total, "work item is", "work items are")} planned; none has begun.`
            : "No work items yet. Work is planned in Iris.",
      };
    case "completed":
      return {
        title: "Project is complete",
        detail: `All ${n(progress!.total, "work item", "work items")} done.`,
      };
    case "at_risk": {
      const reasons = [
        progress!.blocked > 0
          ? n(progress!.blocked, "item is blocked", "items are blocked")
          : null,
        progress!.overdue > 0
          ? n(progress!.overdue, "item is overdue", "items are overdue")
          : null,
      ].filter(Boolean);
      return {
        title: "Project is at risk",
        detail: `${reasons.join(" and ")}.`,
      };
    }
    case "on_track":
      return {
        title: "Project is on track",
        detail: `${n(progress!.active, "item is", "items are")} being worked on${
          teams > 0 ? ` across ${n(teams, "team", "teams")}` : ""
        }; nothing is blocked or overdue.`,
      };
  }
}
