import type {
  SkillEvolutionSettings,
  SkillEvolutionSettingsRequest,
  SkillExtraction,
} from "./api/agora";

/**
 * Atlas's Skill evolution page (../../docs/skill-evolution.md): the
 * settings from their form and what the page sums up.
 */

export const BARS: { value: SkillEvolutionSettings["bar"]; label: string }[] = [
  { value: "no_regression", label: "No worse than the version it replaces" },
  { value: "improvement", label: "Clearly better on the skill's suite" },
];

export const EXTRACTION_STATUS_LABEL: Record<
  SkillExtraction["status"],
  string
> = {
  requested: "Asked for",
  running: "Curator working",
  succeeded: "Proposed a candidate",
  failed: "Failed",
};

export const EXTRACTION_REASON_LABEL: Record<
  SkillExtraction["reason"],
  string
> = {
  person: "Asked for",
  revision: "Revision",
  opportunity: "Opportunity",
  struggling: "Struggling skill",
};

/** The settings' request from the form, or what's wrong with it. */
export function settingsFromForm(
  read: (name: string) => string,
): { request: SkillEvolutionSettingsRequest } | { error: string } {
  const enabled = read("enabled") === "on";
  const projectId = read("projectId") || null;
  const serviceAccountId = read("serviceAccountId") || null;
  const curatorTemplateId = read("curatorTemplateId") || null;
  if (enabled && (!projectId || !serviceAccountId)) {
    return {
      error:
        "Choose the learning project and the service account its tasks run as to turn it on.",
    };
  }
  const whole = (name: string, min: number, max: number, label: string) => {
    const text = read(name);
    if (!text) return undefined;
    const value = Number(text);
    return Number.isInteger(value) && value >= min && value <= max
      ? value
      : `${label} must be a whole number from ${min} to ${max}.`;
  };
  const repetitions = whole("repetitions", 1, 5, "Repetitions");
  const maxRevisions = whole("maxRevisions", 1, 10, "Revisions");
  const maxExtractionsPerWeek = whole(
    "maxExtractionsPerWeek",
    0,
    50,
    "Extractions a week",
  );
  const strugglingPercent = whole(
    "strugglingBelowPercent",
    5,
    50,
    "The struggling threshold",
  );
  for (const value of [
    repetitions,
    maxRevisions,
    maxExtractionsPerWeek,
    strugglingPercent,
  ]) {
    if (typeof value === "string") return { error: value };
  }
  const extractFrom: SkillEvolutionSettings["extractFrom"] = [];
  if (read("extractOpportunities") === "on") extractFrom.push("opportunities");
  if (read("extractStruggling") === "on") extractFrom.push("struggling");
  const cost = read("maxEvaluationCostUsd");
  if (cost && !/^\d+(\.\d{1,2})?$/.test(cost)) {
    return { error: "The evaluation cost limit is dollars, like 5 or 2.50." };
  }
  const bar = read("bar");
  return {
    request: {
      enabled,
      projectId,
      serviceAccountId,
      curatorTemplateId,
      bar: bar === "improvement" ? "improvement" : "no_regression",
      ...(typeof repetitions === "number" ? { repetitions } : {}),
      ...(typeof maxRevisions === "number" ? { maxRevisions } : {}),
      maxEvaluationCostUsd: cost || null,
      extractFrom,
      ...(typeof maxExtractionsPerWeek === "number"
        ? { maxExtractionsPerWeek }
        : {}),
      ...(typeof strugglingPercent === "number"
        ? { strugglingBelow: strugglingPercent / 100 }
        : {}),
    },
  };
}

/** Extractions asked for in the seven days up to `now`, by status. */
export function extractionsThisWeek(
  extractions: readonly SkillExtraction[],
  now: Date,
): { total: number; succeeded: number; failed: number; going: number } {
  const since = now.getTime() - 7 * 24 * 60 * 60 * 1000;
  const recent = extractions.filter(
    (item) => Date.parse(item.createdAt) >= since,
  );
  return {
    total: recent.length,
    succeeded: recent.filter((item) => item.status === "succeeded").length,
    failed: recent.filter((item) => item.status === "failed").length,
    going: recent.filter(
      (item) => item.status === "requested" || item.status === "running",
    ).length,
  };
}

/** What's missing before the curator can run, in sentences. */
export function curatorProblems(settings: SkillEvolutionSettings): string[] {
  if (!settings.enabled)
    return ["Skill evolution is off: nothing is extracted or evaluated."];
  return settings.curatorTemplateId
    ? []
    : [
        "No curator template is chosen, so candidates can be proposed by hand but not extracted from tasks.",
      ];
}

/** A task tree's usage as Pylon gives it: its ID and cost (null without a price). */
export interface TreeCost {
  group: string | null;
  modelCalls: number;
  costUsd: string | null;
}

/** An extraction's cost: dollars, `unpriced` for calls without a price, null before its task. */
export type ExtractionCost = string | "unpriced" | null;

const MICROS = BigInt(1_000_000);

/** A decimal dollar string as millionths (Pylon's amounts have at most six places). */
function micros(amount: string): bigint {
  const [whole, fraction = ""] = amount.split(".");
  return BigInt(whole) * MICROS + BigInt((fraction + "000000").slice(0, 6));
}

function fromMicros(value: bigint): string {
  const whole = value / MICROS;
  const fraction = (value % MICROS)
    .toString()
    .padStart(6, "0")
    .replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : String(whole);
}

/**
 * What the curator's extractions cost (each its task's tree: the curator's
 * calls, never the comparisons', which run as tasks of their own), and this
 * week's total. A task with no usage cost nothing; one whose calls had no
 * price is `unpriced`, and the week's total then says it's partial.
 */
export function extractionCosts(
  extractions: readonly SkillExtraction[],
  usage: readonly TreeCost[],
  now: Date,
): {
  byExtraction: Map<string, ExtractionCost>;
  weekUsd: string;
  weekPartial: boolean;
} {
  const trees = new Map(usage.map((item) => [item.group, item]));
  const since = now.getTime() - 7 * 24 * 60 * 60 * 1000;
  const byExtraction = new Map<string, ExtractionCost>();
  let week = BigInt(0);
  let weekPartial = false;
  for (const extraction of extractions) {
    if (!extraction.taskId) {
      byExtraction.set(extraction.id, null);
      continue;
    }
    const tree = trees.get(extraction.taskId);
    const cost: ExtractionCost = !tree
      ? "0"
      : tree.costUsd === null
        ? tree.modelCalls > 0
          ? "unpriced"
          : "0"
        : tree.costUsd;
    byExtraction.set(extraction.id, cost);
    if (Date.parse(extraction.createdAt) < since) continue;
    if (cost === "unpriced") weekPartial = true;
    else week += micros(cost);
  }
  return { byExtraction, weekUsd: fromMicros(week), weekPartial };
}

/** The tasks whose cost the page shows: the first `shown` extractions' and this week's. */
export function taskIdsToCost(
  extractions: readonly SkillExtraction[],
  shown: number,
  now: Date,
): string[] {
  const since = now.getTime() - 7 * 24 * 60 * 60 * 1000;
  return [
    ...new Set(
      extractions
        .filter(
          (item, index) => index < shown || Date.parse(item.createdAt) >= since,
        )
        .flatMap((item) => (item.taskId ? [item.taskId] : [])),
    ),
  ];
}
