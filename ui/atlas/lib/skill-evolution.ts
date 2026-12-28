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
  for (const value of [repetitions, maxRevisions]) {
    if (typeof value === "string") return { error: value };
  }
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
