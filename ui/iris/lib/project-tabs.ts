/** A project's tabs (`project-tabs.tsx`), each a page of its own. */
export const PROJECT_TABS = [
  { key: "tasks", label: "Tasks", path: "" },
  { key: "work", label: "Work", path: "/work" },
  { key: "meetings", label: "Meetings", path: "/meetings" },
  { key: "sessions", label: "Sessions", path: "/sessions" },
  { key: "knowledge", label: "Knowledge", path: "/knowledge" },
  { key: "automations", label: "Automations", path: "/automations" },
  { key: "workflows", label: "Workflows", path: "/workflows" },
  { key: "evaluations", label: "Evaluations", path: "/evaluations" },
  { key: "settings", label: "Settings", path: "/settings" },
] as const;

export type ProjectTab = (typeof PROJECT_TABS)[number]["key"];

/** The tab a page belongs to: a work item's is Work; a task's, a template's and the project itself's is Tasks. */
export function projectTabOf(
  pathname: string,
  projectPath: string,
): ProjectTab {
  const first = pathname
    .slice(projectPath.length)
    .split("/")
    .filter(Boolean)[0];
  return PROJECT_TABS.find(({ path }) => path === `/${first}`)?.key ?? "tasks";
}
