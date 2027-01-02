import type { components } from "./api/generated/kriterion-api";

type Schemas = components["schemas"];
export type EvaluatorVersionRequest = Schemas["EvaluatorVersionRequest"];
export type SuiteVersionRequest = Schemas["SuiteVersionRequest"];
export type SuiteCase = Schemas["SuiteCase"];
export type SuiteVersionFromTasksRequest =
  Schemas["SuiteVersionFromTasksRequest"];
export type SuiteVersionFromTasksResponse =
  Schemas["SuiteVersionFromTasksResponse"];
export type SkipReason = Schemas["SuiteCaseSkipped"]["reason"];
export type EvaluationRequest = Schemas["EvaluationRequest"];
export type ComparisonRequest = Schemas["EvaluationComparisonRequest"];
export type ComparisonVerdict = Schemas["ComparisonVerdict"];
export type PairedRate = Schemas["PairedRate"];
export type PairedMean = Schemas["PairedMean"];
export type EvaluationStatus = Schemas["EvaluationStatus"];
export type EvaluationResultStatus = Schemas["EvaluationResultStatus"];
type EvaluatorVersion = Schemas["EvaluatorVersionResponse"];
type Evaluation = Schemas["EvaluationResponse"];

/** A form's fields, as text (`valuesOf`). */
export type Fields = Record<string, string | undefined>;

const value = (fields: Fields, name: string) => (fields[name] ?? "").trim();

// --- Agent versions ---

/**
 * Whether Kriterion can evaluate an agent version: published or deprecated,
 * or a draft whose trial is open (docs/skill-evolution.md, Trial versions).
 */
export const evaluable = (version: {
  status: string;
  trial?: { status: "open" | "closed" } | null;
}) => version.status !== "draft" || version.trial?.status === "open";

// --- Evaluators ---

/** What a first evaluator version's rubric starts from. */
export const STARTER_RUBRIC = `Judge whether the work meets the criterion it's given.

Score from 0 to 1:
- 1: it fully meets the criterion, with nothing missing.
- 0.7: it meets it, with small gaps that don't change the outcome.
- 0.4: it meets part of it; something that matters is missing or wrong.
- 0: it doesn't meet it, or there's nothing to judge.

Explain the score in two or three sentences, citing what you saw.`;

/** The evaluator version form's fields from a version (the next one starts from it), or a first one's. */
export function evaluatorFieldsOf(
  version: EvaluatorVersion | undefined,
): Record<string, string> {
  return {
    rubric: version?.rubric ?? STARTER_RUBRIC,
    model: version ? `${version.model.provider}/${version.model.model}` : "",
    temperature: version?.model.temperature?.toString() ?? "",
    maxTokens: version?.model.maxTokens?.toString() ?? "",
    passThreshold: (version?.passThreshold ?? 0.7).toString(),
  };
}

/** An evaluator version's request from its form, or what's wrong. */
export function evaluatorVersionFromForm(
  fields: Fields,
): { request: EvaluatorVersionRequest } | { error: string } {
  const rubric = value(fields, "rubric");
  if (!rubric) return { error: "Write the judge's rubric." };
  const chosen = value(fields, "model");
  const slash = chosen.indexOf("/");
  const provider = chosen.slice(0, slash);
  const model = chosen.slice(slash + 1);
  if (slash < 1 || !model) return { error: "Choose the judge's model." };
  const request: EvaluatorVersionRequest = {
    rubric,
    model: { provider, model },
    passThreshold: 0.7,
  };
  const temperature = value(fields, "temperature");
  if (temperature) {
    const number = Number(temperature);
    if (!Number.isFinite(number) || number < 0 || number > 2)
      return { error: "Temperature is a number from 0 to 2." };
    request.model.temperature = number;
  }
  const maxTokens = value(fields, "maxTokens");
  if (maxTokens) {
    const number = Number(maxTokens);
    if (!Number.isInteger(number) || number < 1 || number > 32000)
      return { error: "Max tokens is a whole number from 1 to 32,000." };
    request.model.maxTokens = number;
  }
  const threshold = value(fields, "passThreshold");
  if (threshold) {
    const number = Number(threshold);
    if (!Number.isFinite(number) || number < 0 || number > 1)
      return { error: "The pass threshold is a score from 0 to 1." };
    request.passThreshold = number;
  }
  return { request };
}

// --- Suites ---

const CASE_KEY = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;

/**
 * What a first suite version starts from: one case whose outcome is a text
 * (an `artifact` check, which any agent can pass; a `command` check needs a
 * version with a sandbox, a `judge` check an evaluator).
 */
export const STARTER_CASES: SuiteCase[] = [
  {
    key: "summary",
    title: "Summarize a change",
    description:
      "Write a three-sentence summary, for a release note, of a change that lets people sign in with a passkey.",
    acceptanceCriteria: [
      {
        key: "text",
        description: "The outcome is a text.",
        check: { type: "artifact", primaryKind: "text" },
      },
    ],
  },
];

/** The suite version form's cases, as JSON to edit (the latest version's, or a first one's). */
export const suiteCasesText = (cases: SuiteCase[] | undefined) =>
  JSON.stringify(cases ?? STARTER_CASES, null, 2);

/**
 * A suite version's request from its cases as JSON, or what's wrong: the
 * shape Kriterion takes (it checks the rest, and Hephaestus the criteria
 * when an evaluation makes the tasks).
 */
export function suiteVersionFromForm(
  fields: Fields,
): { request: SuiteVersionRequest } | { error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value(fields, "cases") || "null");
  } catch (error) {
    return {
      error: `The cases aren't valid JSON: ${(error as Error).message}`,
    };
  }
  if (!Array.isArray(parsed) || parsed.length === 0)
    return { error: "The cases are a JSON list with at least one case." };
  if (parsed.length > 100) return { error: "At most 100 cases." };
  const keys = new Set<string>();
  for (const [index, entry] of parsed.entries()) {
    const at = `Case ${index + 1}`;
    if (!entry || typeof entry !== "object" || Array.isArray(entry))
      return { error: `${at} isn't an object.` };
    const item = entry as Partial<SuiteCase>;
    if (typeof item.key !== "string" || !CASE_KEY.test(item.key))
      return {
        error: `${at} needs a key: letters, digits, . _ and -, starting with a letter or digit.`,
      };
    if (keys.has(item.key))
      return { error: `Two cases have the key ${item.key}.` };
    keys.add(item.key);
    if (typeof item.title !== "string" || !item.title.trim())
      return { error: `${item.key} needs a title.` };
    if (typeof item.description !== "string" || !item.description.trim())
      return { error: `${item.key} needs a description (what to do).` };
    const criteria = item.acceptanceCriteria;
    if (!Array.isArray(criteria) || criteria.length === 0)
      return {
        error: `${item.key} needs at least one acceptance criterion: an evaluation has nothing else to score.`,
      };
    for (const criterion of criteria) {
      const type = (criterion as { check?: { type?: unknown } })?.check?.type;
      if (type === "manual")
        return {
          error: `${item.key}: a manual check can't be in a suite (nobody reviews an evaluation's tasks).`,
        };
      if (type !== "command" && type !== "artifact" && type !== "judge")
        return {
          error: `${item.key}: each criterion's check is a command, an artifact or a judge.`,
        };
    }
  }
  return { request: { cases: parsed as SuiteCase[] } };
}

// --- Evaluations ---

const USD = /^\d{1,9}(\.\d{1,6})?$/;

/** An evaluation's request from its form, or what's wrong. */
export function evaluationFromForm(
  fields: Fields,
): { request: EvaluationRequest } | { error: string } {
  const suite = value(fields, "suite");
  const [suiteId, suiteVersion] = suite.split("@");
  if (!suiteId) return { error: "Choose a suite." };
  const agentVersion = value(fields, "agentVersion");
  const [agentId, agentVersionId] = agentVersion.split("@");
  if (!agentId || !agentVersionId)
    return { error: "Choose the agent version to evaluate." };
  const serviceAccountId = value(fields, "serviceAccountId");
  if (!serviceAccountId)
    return { error: "Choose the service account its tasks run as." };
  const request: EvaluationRequest = {
    suiteId,
    agentId,
    agentVersionId,
    serviceAccountId,
    repetitions: 1,
  };
  if (suiteVersion) request.suiteVersion = Number(suiteVersion);
  const repetitions = value(fields, "repetitions");
  if (repetitions) {
    const number = Number(repetitions);
    if (!Number.isInteger(number) || number < 1 || number > 5)
      return { error: "Repetitions are a whole number from 1 to 5." };
    request.repetitions = number;
  }
  const maxCost = value(fields, "maxCostUsd").replace(/^\$/, "");
  if (maxCost) {
    if (!USD.test(maxCost) || Number(maxCost) <= 0)
      return {
        error: "The cost limit is an amount in dollars, e.g. 5 or 12.50.",
      };
    request.maxCostUsd = maxCost;
  }
  return { request };
}

/**
 * A comparison from its form: an evaluation's fields with two agent
 * versions (`baselineVersion`, `candidateVersion`, each `agentId@versionId`)
 * of one agent.
 */
export function comparisonFromForm(
  fields: Fields,
): { request: ComparisonRequest } | { error: string } {
  const [baselineAgentId, baselineAgentVersionId] = value(
    fields,
    "baselineVersion",
  ).split("@");
  const [candidateAgentId, candidateAgentVersionId] = value(
    fields,
    "candidateVersion",
  ).split("@");
  if (!baselineAgentId || !baselineAgentVersionId)
    return { error: "Choose the version to compare against." };
  if (!candidateAgentId || !candidateAgentVersionId)
    return { error: "Choose the version to judge." };
  if (baselineAgentId !== candidateAgentId)
    return { error: "Compare two versions of the same agent." };
  if (baselineAgentVersionId === candidateAgentVersionId)
    return { error: "Choose two different versions." };
  const parsed = evaluationFromForm({
    ...fields,
    agentVersion: `${baselineAgentId}@${baselineAgentVersionId}`,
  });
  if ("error" in parsed) return parsed;
  const { suiteId, suiteVersion, agentId, serviceAccountId } = parsed.request;
  const { repetitions, maxCostUsd } = parsed.request;
  return {
    request: {
      suiteId,
      ...(suiteVersion ? { suiteVersion } : {}),
      agentId,
      baselineAgentVersionId,
      candidateAgentVersionId,
      serviceAccountId,
      repetitions,
      ...(maxCostUsd ? { maxCostUsd } : {}),
    },
  };
}

const MEASURES = {
  passRate: {
    better: "passes more often than",
    worse: "passes less often than",
    same: "how often they pass",
  },
  firstRoundPassRate: {
    better: "passes on the first round more often than",
    worse: "passes on the first round less often than",
    same: "how often they pass on the first round",
  },
  meanJudgeScore: {
    better: "is scored higher by the judges than",
    worse: "is scored lower by the judges than",
    same: "the judges' scores",
  },
  meanRounds: {
    better: "needs fewer rounds than",
    worse: "needs more rounds than",
    same: "how many rounds they need",
  },
} as const;

export type ComparedMeasure = keyof typeof MEASURES;

/** A verdict on its own, for a list: the candidate against the baseline. */
export const verdictLabel = (verdict: ComparisonVerdict) =>
  ({
    better: "passes more often",
    worse: "passes less often",
    no_clear_difference: "no clear difference",
    too_few: "too few cases to tell",
  })[verdict];

/**
 * A measure's verdict in words, the candidate against the baseline:
 * "Version 8 passes more often than version 7: 100% against 50% (6 cases)."
 */
export function comparisonSentence(
  measure: ComparedMeasure,
  paired: PairedRate | PairedMean,
  candidate: string,
  baseline: string,
): string {
  const words = MEASURES[measure];
  const show = (n: number | null) =>
    n === null ? "–" : measure === "meanRounds" ? n.toFixed(1) : percent(n);
  const figures = `${show(paired.candidate)} against ${show(paired.baseline)} (${paired.cases} ${paired.cases === 1 ? "case" : "cases"})`;
  switch (paired.verdict) {
    case "better":
    case "worse":
      return `${candidate} ${words[paired.verdict]} ${baseline}: ${figures}.`;
    case "no_clear_difference":
      return `No clear difference in ${words.same}: ${figures}.`;
    default:
      return `Too few cases to tell ${words.same}: ${figures}; it takes at least 6.`;
  }
}

const EVALUATION_STATUS: Record<
  EvaluationStatus,
  { label: string; classes: string }
> = {
  running: {
    label: "Running",
    classes: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300",
  },
  completed: {
    label: "Completed",
    classes:
      "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  },
  cancelled: {
    label: "Cancelled",
    classes: "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
  },
};

export const evaluationStatusLabel = (status: EvaluationStatus) =>
  EVALUATION_STATUS[status].label;
export const evaluationStatusClasses = (status: EvaluationStatus) =>
  EVALUATION_STATUS[status].classes;

const RESULT_STATUS: Record<EvaluationResultStatus, string> = {
  pending: "Waiting to start",
  running: "Running",
  succeeded: "Passed",
  failed: "Failed",
  cancelled: "Cancelled",
  rejected: "Refused by Hephaestus",
  awaiting_review: "Passed (waiting for approval)",
};

export const resultStatusLabel = (status: EvaluationResultStatus) =>
  RESULT_STATUS[status];

/** Whether a result counts as passing (as the summary's pass rate counts it). */
export const resultPassed = (status: EvaluationResultStatus) =>
  status === "succeeded" || status === "awaiting_review";

/** A rate or score from 0 to 1 as people read it: "83%", or "–" with nothing to count. */
export const percent = (rate: number | null | undefined) =>
  rate === null || rate === undefined ? "–" : `${Math.round(rate * 100)}%`;

/** `"1.234500"` → `"$1.23"`; null (no price, or not counted yet) → "–". */
export function dollars(amount: string | null | undefined): string {
  if (amount === null || amount === undefined) return "–";
  const number = Number(amount);
  if (!Number.isFinite(number)) return amount;
  return `$${number < 0.01 && number > 0 ? number.toFixed(4) : number.toFixed(2)}`;
}

/** Why an evaluation stopped early, in a sentence; null unless cancelled. */
export function cancellationText(evaluation: Evaluation): string | null {
  const cancellation = evaluation.cancellation;
  if (!cancellation) return null;
  return cancellation.reason === "cost_limit"
    ? `Stopped at its cost limit (${dollars(evaluation.maxCostUsd)}).`
    : "Cancelled by a person.";
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/**
 * Task IDs in what was pasted: IDs or task pages' addresses, separated by
 * anything; the task's ID in an address is the one after `/tasks/`, each
 * once, in order.
 */
export function taskIdsIn(text: string): string[] {
  const ids: string[] = [];
  for (const line of text.split(/[\s,]+/)) {
    const inPath = /\/tasks\/([0-9a-f-]{36})/i.exec(line)?.[1];
    const found = inPath ? [inPath] : (line.match(UUID) ?? []);
    for (const id of found) {
      const lower = id.toLowerCase();
      if (!ids.includes(lower)) ids.push(lower);
    }
  }
  return ids;
}

/** A suite version from tasks, from its form (`taskIds`, `exclude`, `keepCases`). */
export function suiteFromTasksOf(
  fields: Fields,
): { request: SuiteVersionFromTasksRequest } | { error: string } {
  const taskIds = taskIdsIn(value(fields, "taskIds"));
  if (taskIds.length === 0) {
    return {
      error: "Paste the IDs or addresses of the tasks to make cases of.",
    };
  }
  if (taskIds.length > 100) {
    return { error: `At most 100 tasks, not ${taskIds.length}.` };
  }
  const exclude = taskIdsIn(value(fields, "exclude"));
  return {
    request: {
      taskIds,
      ...(exclude.length > 0 ? { exclude } : {}),
      keepCases: fields.keepCases === "on",
    },
  };
}

export const SKIP_REASON_LABEL: Record<SkipReason, string> = {
  excluded: "excluded",
  not_found: "not a task of the organization",
  unfinished: "still running",
  input_files: "it started from uploaded files",
  repository: "it worked in a repository",
  scaffold: "it started from a scaffold",
  context: "it had knowledge pinned",
  untrusted_inputs: "it carried text from outside",
  input_artifacts: "it started from other tasks' artifacts",
  no_criteria: "nothing to check without the reviewer",
};

/** What making a version from tasks did, in a sentence, then each skipped task. */
export function fromTasksSummary(result: SuiteVersionFromTasksResponse): {
  notice: string;
  skipped: string[];
} {
  const used = result.used.length;
  return {
    notice: `Version ${result.version.version} saved with ${result.version.cases.length} ${
      result.version.cases.length === 1 ? "case" : "cases"
    }, ${used} made from ${used === 1 ? "a task" : "tasks"}${
      result.skipped.length > 0 ? `; ${result.skipped.length} skipped` : ""
    }.`,
    skipped: result.skipped.map(
      (item) => `${item.taskId}: ${SKIP_REASON_LABEL[item.reason]}`,
    ),
  };
}
