import type { components } from "./api/generated/kairos-api";
import { taskContextOf } from "./tasks";

type Schemas = components["schemas"];
export type AutomationRequest = Schemas["AutomationRequest"];
export type Automation = Schemas["AutomationResponse"];
export type AutomationRun = Schemas["AutomationRunResponse"];
export type IssueEvent = Schemas["GitHubIssueEventType"];
export type Permission = Schemas["RepositoryPermission"];

export const EVENTS: { value: IssueEvent; label: string }[] = [
  { value: "github.issue.opened", label: "An issue is opened" },
  { value: "github.issue.labeled", label: "An issue is labelled" },
  {
    value: "github.issue-comment.created",
    label: "Someone comments on an issue",
  },
];

export type ConcurrencyPolicy = "queue" | "cancel-previous" | "skip";

export const CONCURRENCY_POLICIES: {
  value: ConcurrencyPolicy;
  label: string;
}[] = [
  { value: "queue", label: "Wait for the earlier task to finish" },
  { value: "cancel-previous", label: "Cancel the earlier task" },
  { value: "skip", label: "Don't start a new task" },
];

export const PERMISSIONS: { value: Permission; label: string }[] = [
  { value: "admin", label: "Admin" },
  { value: "maintain", label: "Maintain" },
  { value: "write", label: "Write (default)" },
  { value: "triage", label: "Triage" },
  { value: "read", label: "Read" },
  { value: "any", label: "Anyone, even without access" },
];

/** The fields a task's text can use (Kairos fills them in). */
export const FIELDS = [
  "issue.number",
  "issue.title",
  "issue.url",
  "repository",
  "author",
  "label",
];

/** The automation form's fields, as text. */
export type AutomationFields = Record<string, string>;

/** The fields the task of work assigned to an agent can use in its concurrency key. */
export const WORK_FIELDS = ["workItem.id", "workItem.type", "agent.id"];

/** A new GitHub issue automation's concurrency key, and a work one's. */
const ISSUE_CONCURRENCY_KEY = "{{repository}}#{{issue.number}}";
const WORK_CONCURRENCY_KEY = "{{workItem.id}}";

/**
 * The concurrency key the form shows for a trigger: what was entered for
 * that trigger, else the trigger's default (each trigger has its own
 * fields, so a key isn't carried from one to the other).
 */
export function concurrencyKeyFor(
  trigger: FormTrigger,
  fields: AutomationFields,
): string {
  const entered = fields.trigger ?? "github.issue";
  if (entered === trigger) return fields.concurrencyKey ?? "";
  return trigger === "ergon.work-assigned"
    ? WORK_CONCURRENCY_KEY
    : ISSUE_CONCURRENCY_KEY;
}

/** The `{{field}}`s a text uses that aren't among `allowed`. */
function unknownFields(text: string, allowed: readonly string[]): string[] {
  return [...text.matchAll(/\{\{\s*([^}]+?)\s*\}\}/g)]
    .map((match) => match[1])
    .filter((field) => !allowed.includes(field));
}

/** What the form can make fire an automation. */
export type FormTrigger = "github.issue" | "ergon.work-assigned";

export const FORM_TRIGGERS: { value: FormTrigger; label: string }[] = [
  { value: "github.issue", label: "Something happens to a GitHub issue" },
  {
    value: "ergon.work-assigned",
    label: "An agent is made responsible for work",
  },
];

/**
 * The automation a new project starts with: an agent made responsible for
 * work starts on it, and what it produces waits for a person's approval.
 * Initium gives an onboarding's first project the same one.
 */
export const NEW_PROJECT_AUTOMATION: AutomationRequest = {
  name: "Start agents on assigned work",
  description: "Made with the project.",
  trigger: {
    type: "ergon.work-assigned",
    agentId: null,
    repositoryLinkId: null,
  },
  action: {
    reviewArtifactKinds: ["*"],
    concurrency: { key: WORK_CONCURRENCY_KEY, policy: "queue" },
  },
};

/** The form's fields for an automation (or a new one's defaults). */
export function fieldsOf(automation?: Automation): AutomationFields {
  if (!automation) {
    return {
      trigger: "github.issue",
      kind: "task",
      event: "github.issue.opened",
      minimumPermission: "write",
      workInRepository: "on",
      concurrencyKey: ISSUE_CONCURRENCY_KEY,
      concurrencyPolicy: "queue",
      reviewMaxRounds: "2",
      title: "Fix #{{issue.number}}: {{issue.title}}",
      instructions:
        "Fix the issue {{issue.url}} in {{repository}}, reported by {{author}}.",
    };
  }
  const { action } = automation;
  // The form edits GitHub issue and work triggers only (`isApiOnlyTrigger`).
  const trigger =
    automation.trigger.type === "github.issue" ? automation.trigger : null;
  const work =
    automation.trigger.type === "ergon.work-assigned"
      ? automation.trigger
      : null;
  return {
    trigger: work ? "ergon.work-assigned" : "github.issue",
    workAgentId: work?.agentId ?? "",
    name: automation.name,
    description: automation.description,
    event: trigger?.event ?? "github.issue.opened",
    repositoryLinkId: automation.trigger.repositoryLinkId ?? "",
    label: trigger?.label ?? "",
    minimumPermission: trigger?.minimumPermission ?? "write",
    includePullRequests: trigger?.includePullRequests ? "on" : "",
    includeAetherOs: trigger?.includeAetherOs ? "on" : "",
    kind: action.template ? "template" : "task",
    agentId: action.task?.agentId ?? "",
    title: action.task?.title ?? "",
    instructions: action.task?.instructions ?? "",
    templateId: action.template?.templateId ?? "",
    templateVersion: action.template?.version
      ? String(action.template.version)
      : "",
    inputs: Object.entries(action.template?.inputs ?? {})
      .map(([name, value]) => `${name}=${value}`)
      .join("\n"),
    // Its own can't be swapped for another: left out, Kairos keeps it.
    serviceAccountId: automation.ownServiceAccount
      ? ""
      : (action.serviceAccountId ?? ""),
    account: automation.ownServiceAccount ? "own" : "named",
    workInRepository: action.workInRepository === false ? "" : "on",
    review: (action.reviewArtifactKinds ?? []).length > 0 ? "all" : "",
    reviewAgentId: action.reviewAgent?.agentId ?? "",
    reviewMaxRounds: String(action.reviewAgent?.maxRounds ?? 2),
    concurrencyKey: action.concurrency?.key ?? "",
    concurrencyPolicy: action.concurrency?.policy ?? "queue",
    context: (action.context ?? []).map((entry) => entry.itemId).join(","),
  };
}

/** The request for the form's fields, or what's wrong with them. */
export function requestOf(
  fields: AutomationFields,
): { request: AutomationRequest } | { error: string } {
  const value = (name: string) => (fields[name] ?? "").trim();
  const on = (name: string) => value(name) === "on";
  if (!value("name")) return { error: "Give the automation a name." };
  if (value("trigger") === "ergon.work-assigned") return workRequestOf(value);
  const event = value("event") as IssueEvent;
  if (!EVENTS.some((entry) => entry.value === event))
    return { error: "Choose what fires it." };
  const permission = (value("minimumPermission") || "write") as Permission;
  if (!PERMISSIONS.some((entry) => entry.value === permission))
    return { error: "Choose who may fire it." };

  let task: AutomationRequest["action"]["task"];
  let template: AutomationRequest["action"]["template"];
  if (value("kind") === "template") {
    if (!value("templateId")) return { error: "Choose a template." };
    const version = value("templateVersion");
    if (version && !/^[1-9][0-9]*$/.test(version))
      return { error: "The template version is a whole number." };
    const inputs: Record<string, string> = {};
    for (const line of value("inputs").split("\n")) {
      if (!line.trim()) continue;
      const at = line.indexOf("=");
      if (at <= 0)
        return { error: `Write each input as name=value ("${line.trim()}").` };
      inputs[line.slice(0, at).trim()] = line.slice(at + 1).trim();
    }
    template = {
      templateId: value("templateId"),
      version: version ? Number(version) : null,
      inputs,
    };
  } else {
    if (!value("agentId")) return { error: "Choose an agent." };
    if (!value("title") || !value("instructions"))
      return { error: "Give the task a title and instructions." };
    task = {
      agentId: value("agentId"),
      title: value("title"),
      instructions: value("instructions"),
    };
  }
  const concurrency = concurrencyOf(value);
  if ("error" in concurrency) return concurrency;
  const context = taskContextOf(value("context").split(","));
  if ("error" in context) return context;
  const review = reviewOf(value);
  if ("error" in review) return review;
  return {
    request: {
      name: value("name"),
      description: value("description"),
      trigger: {
        type: "github.issue",
        event,
        repositoryLinkId: value("repositoryLinkId") || null,
        label: value("label") || null,
        minimumPermission: permission,
        includePullRequests: on("includePullRequests"),
        includeAetherOs: on("includeAetherOs"),
      },
      action: {
        ...(task ? { task } : { template }),
        ...serviceAccountOf(value),
        workInRepository: on("workInRepository"),
        ...review.review,
        concurrency: concurrency.concurrency,
        context: context.context,
      },
    },
  };
}

/**
 * The service account chosen, or none: Kairos then makes the automation its
 * own when it's created, and keeps the one it has when it's changed.
 */
const serviceAccountOf = (value: (name: string) => string) =>
  value("serviceAccountId")
    ? { serviceAccountId: value("serviceAccountId") }
    : {};

/**
 * Who reviews what its tasks produce: a person (approval), and before them
 * an agent, which needs that approval.
 */
function reviewOf(value: (name: string) => string):
  | {
      review: Pick<
        AutomationRequest["action"],
        "reviewArtifactKinds" | "reviewAgent"
      >;
    }
  | { error: string } {
  const approval = value("review") === "all";
  const agentId = value("reviewAgentId");
  if (agentId && !approval) {
    return {
      error:
        "An agent reviews before a person does: check “Everything it produces needs approval” too.",
    };
  }
  if (
    agentId &&
    value("trigger") !== "ergon.work-assigned" &&
    value("kind") !== "template" &&
    agentId === value("agentId")
  ) {
    return {
      error: "An agent can't review its own work: choose another one.",
    };
  }
  return {
    review: {
      reviewArtifactKinds: approval ? ["*"] : [],
      reviewAgent: agentId
        ? { agentId, maxRounds: Number(value("reviewMaxRounds")) || 2 }
        : null,
    },
  };
}

/** The concurrency setting from the form's fields, or what's wrong with them. */
function concurrencyOf(
  value: (name: string) => string,
):
  | { concurrency: AutomationRequest["action"]["concurrency"] }
  | { error: string } {
  const policy = (value("concurrencyPolicy") || "queue") as ConcurrencyPolicy;
  if (!CONCURRENCY_POLICIES.some((entry) => entry.value === policy)) {
    return { error: "Choose what happens to a second task with the same key." };
  }
  return {
    concurrency: value("concurrencyKey")
      ? { key: value("concurrencyKey"), policy }
      : null,
  };
}

/**
 * The request for work assigned to an agent (`ergon.work-assigned`): the
 * task is the work item's, so the action names neither a task nor a
 * template, and the repository is the trigger's.
 */
function workRequestOf(
  value: (name: string) => string,
): { request: AutomationRequest } | { error: string } {
  const unknown = unknownFields(value("concurrencyKey"), WORK_FIELDS);
  if (unknown.length) {
    return {
      error: `The concurrency key can use ${WORK_FIELDS.map((field) => `{{${field}}}`).join(", ")}, not {{${unknown[0]}}}.`,
    };
  }
  const concurrency = concurrencyOf(value);
  if ("error" in concurrency) return concurrency;
  const context = taskContextOf(value("context").split(","));
  if ("error" in context) return context;
  const review = reviewOf(value);
  if ("error" in review) return review;
  return {
    request: {
      name: value("name"),
      description: value("description"),
      trigger: {
        type: "ergon.work-assigned",
        agentId: value("workAgentId") || null,
        repositoryLinkId: value("repositoryLinkId") || null,
      },
      action: {
        ...serviceAccountOf(value),
        ...review.review,
        concurrency: concurrency.concurrency,
        context: context.context,
      },
    },
  };
}

/**
 * Whether an automation's trigger is one the form doesn't write (it writes
 * GitHub issue triggers and work assigned in Ergon, `ergon.work-assigned`):
 * schedules, task outcomes in Hephaestus (`hephaestus.task`) and the
 * platform's events (`event`), made through Kairos's API for now.
 */
export function isApiOnlyTrigger(trigger: Automation["trigger"]): boolean {
  return (
    trigger.type !== "github.issue" && trigger.type !== "ergon.work-assigned"
  );
}

/** What fires an automation, in a sentence. */
export function triggerSummary(
  trigger: Automation["trigger"],
  repositoryName: string | null,
  agentName?: string | null,
): string {
  if (trigger.type === "ergon.work-assigned") {
    const who = trigger.agentId
      ? (agentName ?? "a particular agent")
      : "an agent";
    const repository = repositoryName ? `, working in ${repositoryName}` : "";
    return `When ${who} is made responsible for work in this project, it starts on it${repository}.`;
  }
  if (trigger.type === "schedule") {
    const repository = repositoryName ? `, working in ${repositoryName}` : "";
    return `On the schedule “${trigger.cron}” (${trigger.timezone ?? "UTC"})${repository}.`;
  }
  if (trigger.type === "hephaestus.task") {
    const who = trigger.agentId
      ? (agentName ?? "a particular agent")
      : "an agent";
    const outcomes = trigger.outcomes.join(" or ");
    const repository = repositoryName ? `, working in ${repositoryName}` : "";
    return `When a task of ${who} in this project has ${outcomes}, it starts a task${repository}.`;
  }
  if (trigger.type === "event") {
    const condition = trigger.when ? ", when its condition holds" : "";
    return `On ${trigger.event} in this project${condition}.`;
  }
  const where = repositoryName ?? "any linked repository";
  const what =
    trigger.event === "github.issue.labeled"
      ? `an issue in ${where} is labelled ${trigger.label ? `“${trigger.label}”` : "(any label)"}`
      : trigger.event === "github.issue-comment.created"
        ? `someone comments on an issue in ${where}`
        : `an issue is opened in ${where}`;
  const label =
    trigger.label && trigger.event !== "github.issue.labeled"
      ? ` with the label “${trigger.label}”`
      : "";
  const who =
    trigger.minimumPermission === "any"
      ? "by anyone"
      : `by someone with ${trigger.minimumPermission ?? "write"} access or more`;
  return `When ${what}${label}, ${who}.`;
}

const STATUS: Record<Automation["status"], { label: string; classes: string }> =
  {
    active: {
      label: "Active",
      classes:
        "bg-emerald-50 text-emerald-700 border-emerald-200 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300",
    },
    paused: {
      label: "Paused",
      classes:
        "bg-amber-50 text-amber-700 border-amber-200 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-300",
    },
    archived: {
      label: "Archived",
      classes: "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400",
    },
  };
export const automationStatus = (status: Automation["status"]) =>
  STATUS[status];

const RUN: Record<AutomationRun["status"], string> = {
  requested: "Requested",
  created: "Task created",
  skipped: "Skipped (one already running)",
  rejected: "Refused",
};
export const runStatusLabel = (status: AutomationRun["status"]) => RUN[status];
