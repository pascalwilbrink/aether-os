import type { components } from "./api/generated/ergon-api";
import { BRIEF_LIMITS, itemsFromText, textFromItems } from "./task-brief";
import { criteriaFromJson, rowsFromCriteria } from "./templates";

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
    classes: "bg-zinc-100 text-zinc-600 border-zinc-200 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-400",
  },
  todo: {
    label: "To do",
    classes: "bg-sky-50 text-sky-700 border-sky-200 dark:border-sky-500/20 dark:bg-sky-500/10 dark:text-sky-300",
  },
  in_progress: {
    label: "In progress",
    classes:
      "bg-violet-50 text-violet-700 border-violet-200 dark:border-violet-500/20 dark:bg-violet-500/10 dark:text-violet-300",
  },
  in_review: {
    label: "In review",
    classes:
      "bg-amber-50 text-amber-700 border-amber-200 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-300",
  },
  done: {
    label: "Done",
    classes:
      "bg-emerald-50 text-emerald-700 border-emerald-200 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300",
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
  };
  const criteria = criteriaFromJson(fields.criteria, "AC");
  if ("error" in criteria) return criteria;
  if (criteria.criteria.length > BRIEF_LIMITS.items)
    return { error: `At most ${BRIEF_LIMITS.items} acceptance criteria.` };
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
      // Without a check the reviewer decides.
      acceptanceCriteria: criteria.criteria.map(
        ({ key, description, check }) =>
          check.type === "command"
            ? { key, description, check }
            : { key, description },
      ),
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

/** The criteria editor's rows for work's acceptance criteria. */
const criteriaJson = (criteria: WorkItem["acceptanceCriteria"]) =>
  JSON.stringify(
    rowsFromCriteria(
      criteria.map(({ check, ...criterion }) => ({
        ...criterion,
        check: check ?? { type: "manual" },
      })),
    ),
  );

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
    criteria: criteriaJson(item.acceptanceCriteria),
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

// --- Comments ---

export type WorkComment = Schemas["WorkCommentResponse"];
export type Actor = Schemas["Actor"];

/** Who wrote or did something: a person (by their Pistis user), an agent, or Aether-os itself. */
export function actorName(
  actor: Pick<Actor, "sub" | "subType" | "agentId">,
  names: ReadonlyMap<string, string>,
): string {
  if (actor.agentId)
    return assigneeName({ kind: "agent", id: actor.agentId }, names);
  if (actor.subType === "user")
    return names.get(`user:${actor.sub}`) ?? "Someone";
  return actor.subType === "service" ? "Aether-os" : "A service account";
}

/** A comment's text from its form, or what's wrong. */
export function commentBodyOf(
  fields: Record<string, string | undefined>,
): { body: string } | { error: string } {
  const body = (fields.body ?? "").trim();
  if (!body) return { error: "Write something first." };
  if (body.length > 20000)
    return { error: "A comment is at most 20,000 characters." };
  return { body };
}

// --- Artifacts ---

export type WorkArtifactLink = Schemas["WorkArtifactLinkResponse"];
export type WorkArtifactKind = Schemas["WorkArtifactKind"];
export type WorkArtifactRole = Schemas["WorkArtifactRole"];
type ArtifactLinkRequest = Schemas["WorkArtifactLinkRequest"];

export const ARTIFACT_ROLES: { value: WorkArtifactRole; label: string }[] = [
  { value: "input", label: "Input" },
  { value: "output", label: "Output" },
  { value: "reference", label: "Reference" },
  { value: "evidence", label: "Evidence" },
  { value: "deliverable", label: "Deliverable" },
];
export const artifactRoleLabel = (role: WorkArtifactRole) =>
  ARTIFACT_ROLES.find((entry) => entry.value === role)?.label ?? role;

const ARTIFACT_KINDS: Record<WorkArtifactKind, string> = {
  file: "File",
  pull_request: "Pull request",
  knowledge_item: "Knowledge",
  task_artifact: "Task output",
  link: "Link",
};
export const artifactKindLabel = (kind: WorkArtifactKind) =>
  ARTIFACT_KINDS[kind] ?? kind;

/** What the link form offers: files and task outputs are linked where they're made. */
export const LINKABLE_KINDS = [
  { value: "pull_request", label: "A pull request" },
  { value: "link", label: "A web page" },
  { value: "knowledge_item", label: "Knowledge of the project" },
] as const;

const PULL_REQUEST_URL =
  /^https:\/\/github\.com\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)\/pull\/(\d+)(?:[/?#].*)?$/;
const PULL_REQUEST_REF = /^([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)#(\d+)$/;

/**
 * The request to link an artifact, from the link form, or what's wrong: a
 * pull request (its GitHub URL, or `owner/name#number`), a web page (an
 * `https` URL) or a knowledge item (chosen), with a role and an optional title.
 */
export function artifactLinkOf(
  fields: Record<string, string | undefined>,
): { request: ArtifactLinkRequest } | { error: string } {
  const value = (name: string) => (fields[name] ?? "").trim();
  const role = value("role") as WorkArtifactRole;
  if (!ARTIFACT_ROLES.some((entry) => entry.value === role))
    return { error: "Choose what it is to the work." };
  const title = value("title");
  if (title.length > 200)
    return { error: "A title is at most 200 characters." };
  const named = title ? { title } : {};
  const where = value("where");
  switch (value("kind")) {
    case "pull_request": {
      const match =
        PULL_REQUEST_URL.exec(where) ?? PULL_REQUEST_REF.exec(where);
      if (!match)
        return {
          error: "Give the pull request's GitHub URL, or owner/name#number.",
        };
      return {
        request: {
          role,
          kind: "pull_request",
          repository: match[1],
          number: Number(match[2]),
          ...named,
        },
      };
    }
    case "link": {
      let url: URL;
      try {
        url = new URL(where);
      } catch {
        return { error: "Give the page's address, starting with https://." };
      }
      if (url.protocol !== "https:")
        return { error: "Only https:// addresses can be linked." };
      if (where.length > 2000)
        return { error: "The address is at most 2,000 characters." };
      return { request: { role, kind: "link", url: where, ...named } };
    }
    case "knowledge_item": {
      const id = value("knowledgeItemId");
      if (!UUID.test(id)) return { error: "Choose a knowledge item." };
      return {
        request: {
          role,
          kind: "knowledge_item",
          knowledgeItemId: id,
          ...named,
        },
      };
    }
    default:
      return { error: "Choose what to link." };
  }
}

/**
 * Where an artifact opens: a pull request on GitHub, a web page, and, in a
 * project, its file (a fresh download), knowledge item or task; else null.
 */
export function artifactHref(
  artifact: Pick<
    WorkArtifactLink["artifact"],
    | "kind"
    | "url"
    | "repository"
    | "number"
    | "fileId"
    | "knowledgeItemId"
    | "taskId"
  >,
  projectPath: string | null,
): string | null {
  switch (artifact.kind) {
    case "pull_request":
      return (
        artifact.url ??
        (artifact.repository && artifact.number
          ? `https://github.com/${artifact.repository}/pull/${artifact.number}`
          : null)
      );
    case "link":
      return artifact.url;
    case "file":
      return projectPath && artifact.fileId
        ? `${projectPath}/files/${artifact.fileId}/download`
        : null;
    case "knowledge_item":
      return projectPath && artifact.knowledgeItemId
        ? `${projectPath}/knowledge/${artifact.knowledgeItemId}`
        : null;
    case "task_artifact":
      return projectPath && artifact.taskId
        ? `${projectPath}/tasks/${artifact.taskId}`
        : null;
  }
}

// --- Handoffs ---

export type WorkHandoff = Schemas["WorkHandoffResponse"];
export type WorkHandoffKind = Schemas["WorkHandoffKind"];

export const HANDOFF_KINDS: {
  value: WorkHandoffKind;
  label: string;
  hint: string;
}[] = [
  {
    value: "review",
    label: "Review it",
    hint: "becomes a reviewer when they accept",
  },
  {
    value: "assistance",
    label: "Help with it",
    hint: "becomes a contributor",
  },
  {
    value: "delegation",
    label: "Take it on",
    hint: "becomes responsible",
  },
  {
    value: "takeover",
    label: "Take it over",
    hint: "becomes responsible, e.g. from an agent that failed",
  },
];

/** What a handoff asks, after "to" ("review it", …). */
export const handoffAsk = (kind: WorkHandoffKind) =>
  HANDOFF_ASKS[kind] ?? "take it on";

const HANDOFF_STATUS: Record<WorkHandoff["status"], string> = {
  requested: "Waiting",
  accepted: "Accepted",
  declined: "Declined",
  cancelled: "Withdrawn",
};
export const handoffStatusLabel = (status: WorkHandoff["status"]) =>
  HANDOFF_STATUS[status] ?? status;

/** The request to hand the work to someone, from its form, or what's wrong. */
export function handoffOf(
  fields: Record<string, string | undefined>,
): { request: Schemas["WorkHandoffRequest"] } | { error: string } {
  const to = assigneeOf(fields.to);
  if (!to) return { error: "Choose who to ask." };
  const kind = (fields.kind ?? "") as WorkHandoffKind;
  if (!HANDOFF_KINDS.some((entry) => entry.value === kind))
    return { error: "Choose what to ask." };
  const reason = (fields.reason ?? "").trim();
  if (!reason) return { error: "Say why: they'll read it first." };
  if (reason.length > 2000)
    return { error: "The reason is at most 2,000 characters." };
  return { request: { kind, to, reason } };
}

// --- Queues ---

export type WorkQueue = Schemas["WorkQueueResponse"];
export type WorkQueueFilter = Schemas["WorkQueueFilter"];
type QueueUpdate = Schemas["WorkQueueUpdate"];

/** The open statuses: a queue's work when it names none. */
export const OPEN_STATUSES: WorkItemStatus[] = [
  "backlog",
  "todo",
  "in_progress",
  "in_review",
];

/** A queue's page, in its scope. */
export const queuePath = (scope: WorkScope, queueId?: string) =>
  `${workPath(scope)}/queues${queueId ? `/${queueId}` : ""}`;

/** A template's page, in the scope it's viewed from. */
export const templatePath = (scope: WorkScope, templateId?: string) =>
  `${workPath(scope)}/templates${templateId ? `/${templateId}` : ""}`;

const checked = <T extends string>(
  fields: Record<string, string | undefined>,
  prefix: string,
  values: readonly T[],
) => values.filter((value) => fields[`${prefix}:${value}`] === "on");

/**
 * A queue's name, owner and filter from its form, or what's wrong.
 * Checkboxes are `status:<s>`, `type:<t>`, `priority:<p>`; `responsible` is
 * empty (anyone), `none` or an assignee; `reviewer` empty or an assignee;
 * `owner` empty, a person or a team; `teamId` the owning team.
 */
export function queueOf(
  fields: Record<string, string | undefined>,
): { request: QueueUpdate } | { error: string } {
  const value = (name: string) => (fields[name] ?? "").trim();
  const name = value("name");
  if (!name) return { error: "Give the queue a name." };
  if (name.length > 100) return { error: "A name is at most 100 characters." };
  const description = value("description");
  if (description.length > 4000)
    return { error: "The description is at most 4,000 characters." };
  let owner: QueueUpdate["owner"] = null;
  if (value("owner")) {
    const assignee = assigneeOf(value("owner"));
    if (!assignee || (assignee.kind !== "person" && assignee.kind !== "team"))
      return { error: "The owner is a person or a team." };
    owner = assignee;
  }
  const filter: WorkQueueFilter = {};
  const statuses = checked(fields, "status", WORK_STATUSES);
  if (statuses.length) filter.statuses = statuses;
  const types = checked(
    fields,
    "type",
    WORK_TYPES.map((entry) => entry.value),
  );
  if (types.length) filter.types = types;
  const priorities = checked(
    fields,
    "priority",
    PRIORITIES.map((entry) => entry.value),
  );
  if (priorities.length) filter.priorities = priorities;
  const responsible = value("responsible");
  if (responsible === "none") filter.responsible = { kind: "none" };
  else if (responsible) {
    const assignee = assigneeOf(responsible);
    if (!assignee) return { error: "Choose whose work it is." };
    filter.responsible = assignee;
  }
  if (value("reviewer")) {
    const assignee = assigneeOf(value("reviewer"));
    if (!assignee) return { error: "Choose who reviews it." };
    filter.reviewer = assignee;
  }
  if (value("teamId")) {
    if (!UUID.test(value("teamId"))) return { error: "Choose a team." };
    filter.teamId = value("teamId");
  }
  return {
    request: {
      name,
      ...(description ? { description } : {}),
      owner,
      filter,
    },
  };
}

/** The queue form's fields from a queue (what `queueOf` reads back). */
export function queueFieldsOf(queue: WorkQueue): Record<string, string> {
  const { filter } = queue;
  const fields: Record<string, string> = {
    name: queue.name,
    description: queue.description,
    owner: queue.owner ? assigneeValue(queue.owner) : "",
    responsible:
      filter.responsible?.kind === "none"
        ? "none"
        : filter.responsible?.id
          ? assigneeValue({
              kind: filter.responsible.kind,
              id: filter.responsible.id,
            })
          : "",
    reviewer: filter.reviewer ? assigneeValue(filter.reviewer) : "",
    teamId: filter.teamId ?? "",
  };
  for (const status of filter.statuses ?? []) fields[`status:${status}`] = "on";
  for (const type of filter.types ?? []) fields[`type:${type}`] = "on";
  for (const priority of filter.priorities ?? [])
    fields[`priority:${priority}`] = "on";
  return fields;
}

/** What a queue holds, in a sentence. */
export function queueSummary(
  filter: WorkQueueFilter,
  names: ReadonlyMap<string, string>,
): string {
  const or = (labels: string[]) =>
    labels.length > 1
      ? `${labels.slice(0, -1).join(", ")} or ${labels.at(-1)}`
      : labels[0];
  const statuses = filter.statuses?.length
    ? or(
        filter.statuses.map((status) => workStatus(status).label.toLowerCase()),
      )
    : "open";
  const parts = [
    `${filter.priorities?.length ? `${or(filter.priorities.map((p) => priorityLabel(p).toLowerCase()))}-priority ` : ""}${statuses} ${filter.types?.length ? or(filter.types.map((t) => workTypeLabel(t).toLowerCase())) : "work"}`,
  ];
  if (filter.responsible?.kind === "none")
    parts.push("nobody is responsible for");
  else if (filter.responsible?.id)
    parts.push(
      `${assigneeName({ kind: filter.responsible.kind, id: filter.responsible.id }, names)} is responsible for`,
    );
  if (filter.reviewer)
    parts.push(`${assigneeName(filter.reviewer, names)} reviews`);
  if (filter.teamId)
    parts.push(
      `${assigneeName({ kind: "team", id: filter.teamId }, names)} owns`,
    );
  if (filter.departmentId) parts.push("a department owns");
  const [what, ...conditions] = parts;
  const sentence = conditions.length
    ? `${what} that ${conditions.join(", and that ")}`
    : what;
  return `${sentence.charAt(0).toUpperCase()}${sentence.slice(1)}.`;
}

// --- Templates ---

export type WorkTemplate = Schemas["WorkTemplateResponse"];
export type WorkTemplateContent = Schemas["WorkTemplateContent"];
export type WorkTemplatePart = Schemas["WorkTemplatePart"];

/** A part as the parts editor keeps it: what it shows, and the rest of the part as it was. */
export interface PartRow {
  title: string;
  type: WorkItemType;
  /** An assignee's form value, or "" for no one. */
  responsible: string;
  /** The part's other fields (its brief), carried over unchanged. */
  rest?: Omit<WorkTemplatePart, "title" | "type" | "responsible">;
}

export const partRowsOf = (parts: readonly WorkTemplatePart[] = []) =>
  parts.map(({ title, type, responsible, ...rest }): PartRow => ({
    title,
    type,
    responsible: responsible ? assigneeValue(responsible) : "",
    rest,
  }));

/** The template's parts from the editor's JSON, or what's wrong. */
export function partsOf(
  json: string | undefined,
): { parts: WorkTemplatePart[] } | { error: string } {
  let rows: unknown;
  try {
    rows = JSON.parse(json?.trim() || "[]");
  } catch {
    return { error: "The parts couldn't be read: reload and try again." };
  }
  if (!Array.isArray(rows)) return { error: "The parts couldn't be read." };
  const parts: WorkTemplatePart[] = [];
  for (const row of rows as Partial<PartRow>[]) {
    const title = (row.title ?? "").trim();
    if (!title) continue;
    if (title.length > 300)
      return { error: "A part's title is at most 300 characters." };
    const type = row.type ?? "task";
    if (!WORK_TYPES.some((entry) => entry.value === type))
      return { error: `Choose what kind of work “${title}” is.` };
    let responsible: Assignee | null = null;
    if (row.responsible) {
      responsible = assigneeOf(row.responsible);
      if (!responsible) return { error: `Choose who does “${title}”.` };
    }
    parts.push({ ...(row.rest ?? {}), title, type, responsible });
  }
  if (parts.length > 50) return { error: "A template has at most 50 parts." };
  return { parts };
}

/**
 * A template's name and content from its form, or what's wrong: the work's
 * fields as on the new-work form (without a due date), who is responsible
 * by default, and its parts.
 */
export function templateOf(
  fields: Record<string, string | undefined>,
): { request: Schemas["WorkTemplateUpdate"] } | { error: string } {
  const name = (fields.name ?? "").trim();
  if (!name) return { error: "Give the template a name." };
  if (name.length > 100) return { error: "A name is at most 100 characters." };
  const description = (fields.templateDescription ?? "").trim();
  if (description.length > 4000)
    return { error: "What it's for is at most 4,000 characters." };
  const parsed = contentOf({ ...fields, dueAt: "" });
  if ("error" in parsed) return parsed;
  let responsible: Assignee | null = null;
  if ((fields.responsible ?? "").trim()) {
    responsible = assigneeOf(fields.responsible);
    if (!responsible) return { error: "Choose who is responsible." };
  }
  const parts = partsOf(fields.parts);
  if ("error" in parts) return parts;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { dueAt, ...content } = parsed.content;
  return {
    request: {
      name,
      ...(description ? { description } : {}),
      content: { ...content, responsible, parts: parts.parts },
    },
  };
}

/** The template form's fields from a template (what `templateOf` reads back, but the parts). */
export function templateFieldsOf(
  template: WorkTemplate,
): Record<string, string> {
  const { content } = template;
  return {
    name: template.name,
    templateDescription: template.description,
    title: content.title,
    type: content.type,
    priority: content.priority ?? "medium",
    description: content.description ?? "",
    expectedOutcome: content.expectedOutcome ?? "",
    requirements: textFromItems(content.requirements ?? []),
    constraints: textFromItems(content.constraints ?? []),
    criteria: criteriaJson(content.acceptanceCriteria ?? []),
    needsReview: content.needsReview ? "on" : "",
    responsible: content.responsible ? assigneeValue(content.responsible) : "",
  };
}

/**
 * The request for work from a template, from its form, or what's wrong:
 * where it goes (`project` is a project's ID, or "" outside any project),
 * where it starts, and what replaces the template's title, priority and
 * due date.
 */
export function fromTemplateOf(
  fields: Record<string, string | undefined>,
): { request: Schemas["WorkFromTemplateRequest"] } | { error: string } {
  const value = (name: string) => (fields[name] ?? "").trim();
  const project = value("project");
  if (project && !UUID.test(project)) return { error: "Choose a project." };
  const title = value("title");
  if (title.length > 300)
    return { error: "The title is at most 300 characters." };
  const priority = value("priority");
  if (priority && !PRIORITIES.some((entry) => entry.value === priority))
    return { error: "Choose a priority." };
  const dueAt = value("dueAt");
  if (dueAt && Number.isNaN(Date.parse(dueAt)))
    return { error: "The due date isn't a date." };
  return {
    request: {
      projectId: project || null,
      status: value("status") === "todo" ? "todo" : "backlog",
      source: { kind: "person" },
      ...(title ? { title } : {}),
      ...(priority ? { priority: priority as WorkItemPriority } : {}),
      ...(dueAt ? { dueAt: new Date(dueAt).toISOString() } : {}),
    },
  };
}
