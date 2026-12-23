import type { components } from "./api/generated/themis-api";

type Schemas = components["schemas"];
export type PolicySetScope = Schemas["PolicySetScope"];
export type PolicyModule = Schemas["PolicyModule"];
export type PolicySetVersionRequest = Schemas["PolicySetVersionRequest"];
export type PolicyProblem = Schemas["PolicyProblem"];
type PolicySet = Schemas["PolicySetResponse"];
type PolicySetVersion = Schemas["PolicySetVersionResponse"];

/** A policy set form's or version form's fields, as text (`valuesOf`). */
export type PolicyFields = Record<string, string | undefined>;

export const SCOPES: { value: PolicySetScope; label: string; hint: string }[] =
  [
    {
      value: "organization",
      label: "Organization",
      hint: "every run in the organization",
    },
    {
      value: "project",
      label: "Project",
      hint: "every run in one project",
    },
    {
      value: "agent",
      label: "Agent",
      hint: "only agent versions that pin one of its versions",
    },
  ];

export const scopeLabel = (scope: PolicySetScope) =>
  SCOPES.find((entry) => entry.value === scope)?.label ?? scope;

/** Where a module goes: a relative `.rego` path (Themis's `PolicyModule.path`). */
export const MODULE_PATH = /^[A-Za-z0-9_-]+(\/[A-Za-z0-9_-]+)*\.rego$/;
const MAX_MODULES = 100;

/** What a first version starts from: a tool call policy with its test. */
export const STARTER_MODULES: PolicyModule[] = [
  {
    path: "tool_call.rego",
    content: `package policy.tool_call

default decision := {"decision": "allow"}

decision := {"decision": "deny", "reason": "This tool isn't allowed."} if {
\tinput.tool_name in data.policy.params.denied
}
`,
  },
  {
    path: "tool_call_test.rego",
    content: `package policy.tool_call_test

import data.policy.tool_call

test_denied_tool if {
\ttool_call.decision.decision == "deny" with input as {"tool_name": "shell"}
\t\twith data.policy.params.denied as ["shell"]
}
`,
  },
];
export const STARTER_PARAMS = { denied: [] as string[] };

/** The version form's fields from a version (the next one starts from it), or a first one's. */
export function policyFieldsOf(
  version: Pick<PolicySetVersion, "modules" | "params"> | undefined,
): Record<string, string> {
  return {
    modules: JSON.stringify(version?.modules ?? STARTER_MODULES),
    params: JSON.stringify(version?.params ?? STARTER_PARAMS, null, 2),
  };
}

/** The editor's modules from its hidden field (none when it's not a list of modules). */
export function modulesOf(text: string | undefined): PolicyModule[] {
  try {
    const parsed: unknown = JSON.parse(text ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.map((entry) => ({
      path: String((entry as PolicyModule)?.path ?? ""),
      content: String((entry as PolicyModule)?.content ?? ""),
    }));
  } catch {
    return [];
  }
}

/** A version's request from the form (modules from the editor, params as JSON), or what's wrong. */
export function policyVersionFromForm(
  fields: PolicyFields,
): { request: PolicySetVersionRequest } | { error: string } {
  const modules = modulesOf(fields.modules)
    .map((item) => ({ path: item.path.trim(), content: item.content }))
    .filter((item) => item.path || item.content.trim());
  if (modules.length === 0) return { error: "Write at least one module." };
  if (modules.length > MAX_MODULES)
    return { error: `At most ${MAX_MODULES} modules.` };
  const seen = new Set<string>();
  for (const item of modules) {
    if (!MODULE_PATH.test(item.path))
      return {
        error: `"${item.path || "(no name)"}" isn't a module path: letters, digits, _ and -, folders with /, ending in .rego.`,
      };
    if (seen.has(item.path))
      return { error: `Two modules are called ${item.path}.` };
    seen.add(item.path);
    if (!item.content.trim()) return { error: `${item.path} is empty.` };
  }
  const text = (fields.params ?? "").trim();
  let params: Record<string, unknown> = {};
  if (text) {
    try {
      const parsed: unknown = JSON.parse(text);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
        return { error: 'Params are a JSON object, e.g. {"denied": []}.' };
      params = parsed as Record<string, unknown>;
    } catch {
      return { error: "Params aren't valid JSON." };
    }
  }
  return { request: { modules, params } };
}

/** A check's problem in one line: where (module and row) and what. */
export function problemLine(problem: PolicyProblem): string {
  const where = problem.path
    ? `${problem.path}${problem.row === null ? "" : `:${problem.row}`}`
    : null;
  return `${STAGES[problem.stage]}${where ? ` · ${where}` : ""}: ${problem.message}`;
}

const STAGES: Record<PolicyProblem["stage"], string> = {
  rules: "Themis's rules",
  compile: "Compiling",
  test: "Tests",
  evaluate: "Evaluating",
};

/**
 * The versions an agent version may pin: the published version of each
 * active `agent` set. The current pin stays a choice (as it is) when it's
 * no longer one of them.
 */
export function pinChoices(
  sets: PolicySet[],
  current: string | null | undefined,
): { value: string; label: string }[] {
  const choices = sets
    .filter(
      (set) =>
        set.scope === "agent" &&
        set.status === "active" &&
        set.publishedVersionId,
    )
    .map((set) => ({
      value: set.publishedVersionId as string,
      label: set.name,
    }));
  if (current && !choices.some((choice) => choice.value === current)) {
    choices.push({
      value: current,
      label: "The current pin (no longer published)",
    });
  }
  return choices;
}
