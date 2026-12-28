/**
 * The sidebar's sections and what's current. An item without a `path` isn't
 * built yet: the sidebar shows it, marked "Soon", without a link.
 */
export type SidebarIconName =
  | "dashboard"
  | "hierarchy"
  | "users"
  | "id-badge"
  | "inbox"
  | "key"
  | "briefcase"
  | "window"
  | "agent"
  | "council"
  | "puzzle"
  | "flask"
  | "target"
  | "rocket"
  | "book"
  | "tag"
  | "layers"
  | "clipboard-check"
  | "zap"
  | "workflow"
  | "pulse"
  | "plug"
  | "chip"
  | "shield"
  | "filter"
  | "user-cog"
  | "sliders";

export interface SidebarItem {
  label: string;
  icon: SidebarIconName;
  /** Under `/orgs/<id>`; "" is the dashboard. None: not built yet. */
  path?: string;
}

export interface SidebarGroup {
  title: string;
  items: SidebarItem[];
}

export const SIDEBAR: SidebarGroup[] = [
  {
    title: "Overview",
    items: [{ label: "Dashboard", icon: "dashboard", path: "" }],
  },
  {
    title: "Organization",
    items: [
      { label: "Departments", icon: "hierarchy", path: "/departments" },
      { label: "Teams", icon: "users", path: "/teams" },
      { label: "People", icon: "id-badge", path: "/people" },
      { label: "Projects", icon: "briefcase", path: "/projects" },
      // Archeion's starter kits and templates; new projects from a kit.
      { label: "Templates & kits", icon: "layers", path: "/catalog" },
      { label: "Applications", icon: "window" },
    ],
  },
  {
    title: "AI workforce",
    items: [
      { label: "Agents", icon: "agent", path: "/agents" },
      { label: "Councils", icon: "council", path: "/councils" },
      { label: "Capabilities", icon: "puzzle", path: "/capabilities" },
      { label: "Evaluations", icon: "flask", path: "/evaluations" },
      // Kriterion's outcomes: whether each agent's versions are getting better.
      { label: "Agent quality", icon: "target", path: "/agent-quality" },
      { label: "Deployments", icon: "rocket" },
    ],
  },
  {
    title: "Knowledge",
    items: [
      // Episteme's governed knowledge, overseen (written and reviewed in Iris).
      { label: "Knowledge resources", icon: "book", path: "/knowledge" },
      // Episteme's concepts: the organization's own terms.
      { label: "Vocabulary", icon: "tag", path: "/vocabulary" },
      // Episteme's categories and each kind's metadata fields.
      { label: "Taxonomy", icon: "layers", path: "/taxonomy" },
      {
        label: "Reviews & approvals",
        icon: "clipboard-check",
        path: "/reviews",
      },
    ],
  },
  {
    title: "Automation",
    items: [
      { label: "Workflows", icon: "workflow", path: "/workflows" },
      { label: "Triggers", icon: "zap", path: "/triggers" },
      { label: "Executions", icon: "pulse", path: "/executions" },
    ],
  },
  {
    title: "Platform",
    items: [
      { label: "Integrations", icon: "plug", path: "/integrations" },
      { label: "Models & providers", icon: "chip", path: "/models" },
      { label: "Policies", icon: "shield", path: "/policies" },
      { label: "Audit log", icon: "filter", path: "/audit" },
    ],
  },
  {
    title: "Administration",
    items: [
      // Who has access, with which organization role (the Members page).
      { label: "Users & accounts", icon: "user-cog", path: "/members" },
      // Who's been invited, with which role, and what came of it.
      { label: "Invitations", icon: "inbox", path: "/invitations" },
      { label: "Roles & permissions", icon: "key", path: "/roles" },
      { label: "Settings", icon: "sliders", path: "/settings" },
    ],
  },
];

/**
 * Whether an item's page is the one shown (or one under it): the dashboard
 * only on its own path, a section on its path and the pages below it.
 */
export function isCurrent(
  pathname: string,
  organizationId: string,
  path: string,
): boolean {
  const base = `/orgs/${organizationId}`;
  const href = base + path;
  if (path === "") return pathname === base || pathname === `${base}/`;
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** Up to two initials: "Aether Systems" → "AS", "ada" → "A". */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  const letters =
    words.length === 1 ? words[0][0] : words[0][0] + words[words.length - 1][0];
  return letters.toUpperCase();
}
