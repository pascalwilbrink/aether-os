import type { components } from "./api/generated/ergon-api";
import { BRIEF_LIMITS, itemsFromText } from "./task-brief";

type Schemas = components["schemas"];
export type WorkItem = Schemas["WorkItemResponse"];
export type WorkItemRequest = Schemas["WorkItemRequest"];
export type WorkItemStatus = Schemas["WorkItemStatus"];
export type WorkItemType = Schemas["WorkItemType"];
export type WorkItemPriority = Schemas["WorkItemPriority"];
export type WorkItemAction = Schemas["WorkItemAction"];
export type WorkAssignment = Schemas["WorkAssignmentResponse"];
export type WorkAssignmentRole = Schemas["WorkAssignmentRole"];
export type Assignee = Schemas["Assignee"];
export type WorkActivity = Schemas["WorkActivityResponse"];

export const WORK_TYPES: { value: WorkItemType; label: string }[] = [
  { value: "task", label: "Task" },
  { value: "bug", label: "Bug" },
  { value: "feature", label: "Feature" },
  { value: "improvement", label: "Improvement" },
  { value: "research", label: "Research" },
  { value: "incident", label: "Incident" },
  { value: "review", label: "Review" },
  { value: "initiative", label: "Initiative" },
];
export const workTypeLabel = (type: WorkItemType) =>
  WORK_TYPES.find((entry) => entry.value === type)?.label ?? type;

export const PRIORITIES: { value: WorkItemPriority; label: string }[] = [
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
  { value: "urgent", label: "Urgent" },
];
export const priorityLabel = (priority: WorkItemPriority) =>
  PRIORITIES.find((entry) => entry.value === priority)?.label ?? priority;

const STATUS: Record<WorkItemStatus, { label: string; classes: string }> = {
  backlog: {
    label: "Backlog",
    classes: "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
  },
  todo: {
    label: "To do",
    classes: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300",
  },
  in_progress: {
    label: "In progress",
    classes:
      "bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-300",
  },
  in_review: {
    label: "In review",
    classes:
      "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  },
  done: {
    label: "Done",
    classes:
      "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  },
  cancelled: {
    label: "Cancelled",
    classes: "bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-500",
  },
};
export const WORK_STATUSES = Object.keys(STATUS) as WorkItemStatus[];
export const workStatus = (status: WorkItemStatus) => STATUS[status];
export const isWorkItemStatus = (value: unknown): value is WorkItemStatus =>
  typeof value === "string" && value in STATUS;

const ACTION_LABELS: Record<WorkItemAction, string> = {
  plan: "Move to To do",
  defer: "Back to the backlog",
  start: "Start",
  stop: "Stop",
  submit: "Submit for review",
  request_changes: "Request changes",
  approve: "Approve",
  complete: "Complete",
  cancel: "Cancel",
  reopen: "Reopen",
};
export const actionLabel = (action: WorkItemAction) => ACTION_LABELS[action];

/**
 * The transitions a work item's status allows (Ergon's `WorkItemAction`):
 * `complete` only without `needsReview`, `cancel` from any open status.
 */
export function workActions(
  item: Pick<WorkItem, "status" | "needsReview">,
): WorkItemAction[] {
  switch (item.status) {
    case "backlog":
      return ["plan", "cancel"];
    case "todo":
      return ["start", "defer", "cancel"];
    case "in_progress":
      return item.needsReview
        ? ["submit", "stop", "cancel"]
        : ["complete", "submit", "stop", "cancel"];
    case "in_review":
      return ["approve", "request_changes", "cancel"];
    case "done":
    case "cancelled":
      return ["reopen"];
  }
}

export const isWorkItemAction = (value: unknown): value is WorkItemAction =>
  typeof value === "string" && value in ACTION_LABELS;

/** Whether people and agents can still be assigned (not `done` or `cancelled`). */
export const isOpen = (item: Pick<WorkItem, "status">) =>
  item.status !== "done" && item.status !== "cancelled";

export const ROLES: { value: WorkAssignmentRole; label: string }[] = [
  { value: "responsible", label: "Responsible" },
  { value: "contributor", label: "Contributor" },
  { value: "reviewer", label: "Reviewer" },
  { value: "observer", label: "Observer" },
];
export const roleLabel = (role: WorkAssignmentRole) =>
  ROLES.find((entry) => entry.value === role)?.label ?? role;

/** An assignee as a form's value: `person:<id>` or `agent:<id>`. */
export const assigneeValue = (assignee: Pick<Assignee, "kind" | "id">) =>
  `${assignee.kind}:${assignee.id}`;

/** The assignee a form's value names, or null. */
export function assigneeOf(value: string | undefined): Assignee | null {
  const match = /^(person|agent):([0-9a-f-]{36})$/i.exec((value ?? "").trim());
  return match ? { kind: match[1] as Assignee["kind"], id: match[2] } : null;
}

/** An assignee's name from the people and agents known, else what they are. */
export function assigneeName(
  assignee: Pick<Assignee, "kind" | "id">,
  names: ReadonlyMap<string, string>,
): string {
  return (
    names.get(assigneeValue(assignee)) ??
    (assignee.kind === "agent" ? "An agent" : "A person")
  );
}

/** The request to assign someone, from the assignment form, or what's wrong. */
export function assignmentOf(
  fields: Record<string, string | undefined>,
): { request: Schemas["WorkAssignmentRequest"] } | { error: string } {
  const assignee = assigneeOf(fields.assignee);
  if (!assignee) return { error: "Choose a person or an agent." };
  const role = (fields.role ?? "responsible") as WorkAssignmentRole;
  if (!ROLES.some((entry) => entry.value === role))
    return { error: "Choose a role." };
  const reason = (fields.reason ?? "").trim();
  return {
    request: { assignee, role, ...(reason ? { reason } : {}) },
  };
}

/** The request for a new work item of the project, from its form, or what's wrong. */
export function newWorkItemOf(
  fields: Record<string, string | undefined>,
  projectId: string,
  departmentId: string | null,
): { request: WorkItemRequest } | { error: string } {
  const value = (name: string) => (fields[name] ?? "").trim();
  const title = value("title");
  if (!title) return { error: "Give the work a title." };
  if (title.length > 300)
    return { error: "The title is at most 300 characters." };
  const type = (value("type") || "task") as WorkItemType;
  if (!WORK_TYPES.some((entry) => entry.value === type))
    return { error: "Choose what kind of work it is." };
  const priority = (value("priority") || "medium") as WorkItemPriority;
  if (!PRIORITIES.some((entry) => entry.value === priority))
    return { error: "Choose a priority." };
  const status = value("status") === "todo" ? "todo" : "backlog";
  const lists = {
    requirements: itemsFromText(value("requirements"), "REQ"),
    constraints: itemsFromText(value("constraints"), "CON"),
    acceptanceCriteria: itemsFromText(value("acceptanceCriteria"), "AC"),
  };
  for (const list of Object.values(lists)) {
    if ("error" in list) return list;
    if (list.items.length > BRIEF_LIMITS.items)
      return { error: `At most ${BRIEF_LIMITS.items} lines each.` };
  }
  const items = (list: (typeof lists)[keyof typeof lists]) =>
    "items" in list ? list.items : [];
  const dueAt = value("dueAt");
  if (dueAt && Number.isNaN(Date.parse(dueAt)))
    return { error: "The due date isn't a date." };
  const expectedOutcome = value("expectedOutcome");
  return {
    request: {
      projectId,
      departmentId,
      status,
      source: { kind: "person" },
      type,
      title,
      description: value("description"),
      priority,
      needsReview: value("needsReview") === "on",
      requirements: items(lists.requirements),
      constraints: items(lists.constraints),
      acceptanceCriteria: items(lists.acceptanceCriteria),
      expectedOutcome: expectedOutcome || null,
      dueAt: dueAt ? new Date(dueAt).toISOString() : null,
    },
  };
}

/** One entry of a work item's activity, in a sentence. */
export function activitySentence(
  entry: Pick<WorkActivity, "kind" | "details">,
  names: ReadonlyMap<string, string>,
): string {
  const details = entry.details as Record<string, unknown>;
  const text = (key: string) =>
    typeof details[key] === "string" ? (details[key] as string) : null;
  const status = (key: string) => {
    const value = text(key);
    return value && isWorkItemStatus(value) ? workStatus(value).label : value;
  };
  const who = () => {
    const assignee = details.assignee as Assignee | undefined;
    return assignee?.kind && assignee.id
      ? assigneeName(assignee, names)
      : "Someone";
  };
  const role = () => {
    const value = text("role") as WorkAssignmentRole | null;
    return value ? roleLabel(value).toLowerCase() : "assigned";
  };
  switch (entry.kind) {
    case "created":
      return "Created.";
    case "updated": {
      const fields = Array.isArray(details.fields)
        ? (details.fields as string[])
        : [];
      return fields.length ? `Changed ${fields.join(", ")}.` : "Changed.";
    }
    case "status_changed":
      return `${status("from") ?? "?"} → ${status("to") ?? "?"}${text("reason") ? `: ${text("reason")}` : "."}`;
    case "assignment_started":
      return `${who()} made ${role()}.`;
    case "assignment_ended":
      return `${who()} no longer ${role()}.`;
    case "dependency_added":
      return `A dependency (${text("kind") ?? "?"}) added.`;
    case "dependency_removed":
      return `A dependency (${text("kind") ?? "?"}) removed.`;
    case "execution_started":
      return "An agent's task started.";
    case "execution_finished":
      return `An agent's task finished: ${text("status") ?? "?"}${text("failureReason") ? ` (${text("failureReason")})` : ""}.`;
  }
}
