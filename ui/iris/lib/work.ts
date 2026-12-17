import type { components } from "./api/generated/ergon-api";
import { BRIEF_LIMITS, itemsFromText, textFromItems } from "./task-brief";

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
export type WorkItemUpdate = Schemas["WorkItemUpdate"];
export type WorkDependency = Schemas["WorkDependencyResponse"];
export type WorkDependencyRequest = Schemas["WorkDependencyRequest"];
export type WorkExecution = Schemas["WorkExecutionResponse"];

/** Where work lives: a project's, or the organization's outside any project. */
export interface WorkScope {
  organizationId: string;
  projectId: string | null;
}

/** The Work page of a scope. */
export const workPath = ({ organizationId, projectId }: WorkScope) =>
  projectId
    ? `/orgs/${organizationId}/projects/${projectId}/work`
    : `/orgs/${organizationId}/work`;

/** A work item's page, in its own scope. */
export const workItemPath = (
  item: Pick<WorkItem, "organizationId" | "projectId" | "id">,
) => `${workPath(item)}/${item.id}`;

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
  const match = /^(person|team|agent|council):([0-9a-f-]{36})$/i.exec(
    (value ?? "").trim(),
  );
  return match ? { kind: match[1] as Assignee["kind"], id: match[2] } : null;
}

/** An assignee's name from the people and agents known, else what they are. */
export function assigneeName(
  assignee: Pick<Assignee, "kind" | "id">,
  names: ReadonlyMap<string, string>,
): string {
  return names.get(assigneeValue(assignee)) ?? ASSIGNEE_KINDS[assignee.kind];
}

const ASSIGNEE_KINDS: Record<Assignee["kind"], string> = {
  person: "A person",
  team: "A team",
  agent: "An agent",
  council: "A council",
};

/** What kind of assignee it is, in a word. */
export function assigneeKindLabel(kind: Assignee["kind"]): string {
  return ASSIGNEE_KINDS[kind].replace(/^an? /i, "");
}

/** The request to assign someone, from the assignment form, or what's wrong. */
export function assignmentOf(
  fields: Record<string, string | undefined>,
): { request: Schemas["WorkAssignmentRequest"] } | { error: string } {
  const assignee = assigneeOf(fields.assignee);
  if (!assignee)
    return { error: "Choose a person, a team, an agent or a council." };
  const role = (fields.role ?? "responsible") as WorkAssignmentRole;
  if (!ROLES.some((entry) => entry.value === role))
    return { error: "Choose a role." };
  const reason = (fields.reason ?? "").trim();
  return {
    request: { assignee, role, ...(reason ? { reason } : {}) },
  };
}

/** The content of a work item (what an update replaces), from its form, or what's wrong. */
function contentOf(
  fields: Record<string, string | undefined>,
):
  | { content: Omit<WorkItemUpdate, "departmentId" | "teamId"> }
  | { error: string } {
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
    content: {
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

/**
 * The request for new work, from its form, or what's wrong: in a project
 * (its department as the work's) or the organization's outside any, and a
 * child of `parentId` when given (in its parent's project).
 */
export function newWorkItemOf(
  fields: Record<string, string | undefined>,
  where: {
    projectId: string | null;
    departmentId: string | null;
    parentId?: string | null;
  },
): { request: WorkItemRequest } | { error: string } {
  const parsed = contentOf(fields);
  if ("error" in parsed) return parsed;
  const status = (fields.status ?? "").trim() === "todo" ? "todo" : "backlog";
  return {
    request: {
      projectId: where.projectId,
      ...(where.parentId ? { parentId: where.parentId } : {}),
      departmentId: where.departmentId,
      status,
      source: { kind: "person" },
      ...parsed.content,
    },
  };
}

/** The edit form's fields from a work item (what `workItemUpdateOf` reads back). */
export function workFieldsOf(item: WorkItem): Record<string, string> {
  return {
    title: item.title,
    type: item.type,
    priority: item.priority,
    dueAt: item.dueAt ? item.dueAt.slice(0, 10) : "",
    description: item.description,
    expectedOutcome: item.expectedOutcome ?? "",
    requirements: textFromItems(item.requirements),
    constraints: textFromItems(item.constraints),
    acceptanceCriteria: textFromItems(item.acceptanceCriteria),
    needsReview: item.needsReview ? "on" : "",
  };
}

/**
 * The update replacing a work item's content, from the edit form, or what's
 * wrong. Its department and team stay as they are; a due date left on the
 * same day keeps its time.
 */
export function workItemUpdateOf(
  fields: Record<string, string | undefined>,
  item: Pick<WorkItem, "departmentId" | "teamId" | "dueAt">,
): { request: WorkItemUpdate } | { error: string } {
  const parsed = contentOf(fields);
  if ("error" in parsed) return parsed;
  const sameDay =
    item.dueAt && (fields.dueAt ?? "").trim() === item.dueAt.slice(0, 10);
  return {
    request: {
      ...parsed.content,
      dueAt: sameDay ? item.dueAt : parsed.content.dueAt,
      departmentId: item.departmentId,
      teamId: item.teamId,
    },
  };
}

/** How the work item on the page relates to another, as the dependency form offers it. */
export const DEPENDENCY_CHOICES = [
  { value: "blocks", label: "Blocks" },
  { value: "blocked_by", label: "Is blocked by" },
  { value: "relates_to", label: "Relates to" },
] as const;
export type DependencyChoice = (typeof DEPENDENCY_CHOICES)[number]["value"];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The dependency to add between the work item on the page and another, from its form, or what's wrong. */
export function dependencyOf(
  fields: Record<string, string | undefined>,
  workItemId: string,
): { request: WorkDependencyRequest } | { error: string } {
  const other = (fields.other ?? "").trim();
  if (!UUID.test(other)) return { error: "Choose a work item." };
  if (other === workItemId) return { error: "Work can't depend on itself." };
  switch (fields.relation) {
    case "blocks":
      return {
        request: {
          kind: "blocks",
          fromWorkItemId: workItemId,
          toWorkItemId: other,
        },
      };
    case "blocked_by":
      return {
        request: {
          kind: "blocks",
          fromWorkItemId: other,
          toWorkItemId: workItemId,
        },
      };
    case "relates_to":
      return {
        request: {
          kind: "relates_to",
          fromWorkItemId: workItemId,
          toWorkItemId: other,
        },
      };
    default:
      return { error: "Choose how they're related." };
  }
}

/** A dependency seen from one of its work items: the other one and how they relate. */
export interface DependencySide {
  dependency: WorkDependency;
  otherId: string;
}

/**
 * A work item's dependencies from its side: what it blocks, what blocks it,
 * and what it relates to.
 */
export function dependencySides(
  dependencies: readonly WorkDependency[],
  workItemId: string,
): {
  blocks: DependencySide[];
  blockedBy: DependencySide[];
  relatesTo: DependencySide[];
} {
  const sides = {
    blocks: [] as DependencySide[],
    blockedBy: [] as DependencySide[],
    relatesTo: [] as DependencySide[],
  };
  for (const dependency of dependencies) {
    const from = dependency.fromWorkItemId === workItemId;
    const otherId = from ? dependency.toWorkItemId : dependency.fromWorkItemId;
    if (dependency.kind === "relates_to")
      sides.relatesTo.push({ dependency, otherId });
    else if (from) sides.blocks.push({ dependency, otherId });
    else sides.blockedBy.push({ dependency, otherId });
  }
  return sides;
}

/** What a handoff of each kind asks, after "to". */
const HANDOFF_ASKS: Record<string, string> = {
  review: "review it",
  delegation: "take it on",
  assistance: "help with it",
  takeover: "take it over",
};

const HANDOFF_DECISIONS: Record<string, string> = {
  accepted: "Accepted",
  declined: "Declined",
  cancelled: "Withdrew",
};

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
      return text("executor") === "workflow"
        ? "A workflow run started."
        : "An agent's task started.";
    case "execution_finished":
      return `${text("executor") === "workflow" ? "A workflow run" : "An agent's task"} finished: ${text("status") ?? "?"}${text("failureReason") ? ` (${text("failureReason")})` : ""}.`;
    case "comment_added":
      return "Commented.";
    case "comment_edited":
      return "Edited a comment.";
    case "comment_deleted":
      return "Deleted a comment.";
    case "artifact_linked":
      return `Linked ${text("title") ?? "an artifact"} (${text("role") ?? "?"}).`;
    case "handoff_requested":
    case "handoff_resolved": {
      const to = details.to as Assignee | undefined;
      const whom = to?.kind && to.id ? assigneeName(to, names) : "someone";
      const ask = HANDOFF_ASKS[text("kind") ?? ""] ?? "take it on";
      const why = text("reason") ? `: ${text("reason")}` : ".";
      return entry.kind === "handoff_requested"
        ? `Asked ${whom} to ${ask}${why}`
        : `${HANDOFF_DECISIONS[text("status") ?? ""] ?? "Answered"} the request for ${whom} to ${ask}${why}`;
    }
    case "artifact_unlinked":
      return `Unlinked ${text("title") ?? "an artifact"} (${text("role") ?? "?"}).`;
  }
}

/**
 * An execution in a few words, and the task page it links to (a project's
 * task only): a task an agent ran, or a workflow run in Kairos.
 */
export function executionSummary(
  execution: Pick<WorkExecution, "executor" | "taskId" | "agentId">,
  names: ReadonlyMap<string, string>,
  projectPath: string | null,
): { label: string; href: string | null } {
  if (execution.executor === "workflow" || !execution.taskId)
    return { label: "Workflow run", href: null };
  const agent = execution.agentId
    ? assigneeName({ kind: "agent", id: execution.agentId }, names)
    : "an agent";
  return {
    label: `Task by ${agent}`,
    href: projectPath ? `${projectPath}/tasks/${execution.taskId}` : null,
  };
}
