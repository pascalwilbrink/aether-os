import type { AgoraSchema, SkillCandidate } from "./api";
import { skillFilesFromForm, type SkillFile } from "./skills";

export type CandidateStatus = AgoraSchema<"SkillCandidateStatus">;
export type CandidateEvaluation = AgoraSchema<"SkillCandidateEvaluation">;
export type CandidateComparison = AgoraSchema<"SkillCandidateComparison">;
export type CandidateComment = AgoraSchema<"SkillCandidateComment">;
type Verdict = AgoraSchema<"ComparisonVerdict">;

export const CANDIDATE_STATUS_LABELS: Record<CandidateStatus, string> = {
  check_failed: "Failed its checks",
  evaluating: "Being evaluated",
  ready: "Ready for review",
  below_bar: "Below the bar",
  changes_requested: "Changes requested",
  approved: "Approved",
  rejected: "Rejected",
  withdrawn: "Withdrawn",
};

/** The statuses offered as a filter, those waiting for someone first. */
export const CANDIDATE_STATUSES = Object.keys(
  CANDIDATE_STATUS_LABELS,
) as CandidateStatus[];

export const CHECK_LABELS: Record<
  AgoraSchema<"SkillCandidateCheck">["code"],
  string
> = {
  invalid_folder: "Not a valid skill folder",
  name_taken: "Another skill has this name",
  skill_unavailable: "The skill can't take a new version",
  secret: "Looks like a secret",
  network: "Reaches the network",
  outside_workspace: "Works outside the workspace",
  project_fact: "Looks like a project's fact, not how to work",
};

/** What a person may do with a candidate in its status. */
export function candidateActions(candidate: Pick<SkillCandidate, "status">) {
  const { status } = candidate;
  const decidable = status === "ready" || status === "below_bar";
  return {
    approve: status === "ready",
    reject: decidable,
    requestChanges: decidable,
    revise: status === "changes_requested",
    withdraw: !["approved", "rejected", "withdrawn"].includes(status),
  };
}

const VERDICT_WORDS: Record<Verdict, string> = {
  better: "better",
  worse: "worse",
  no_clear_difference: "no clear difference",
  too_few: "too few cases to tell",
};

const MEASURES: [keyof AgoraSchema<"SkillCandidateVerdicts">, string][] = [
  ["passRate", "pass rate"],
  ["firstRoundPassRate", "first-round pass rate"],
  ["meanJudgeScore", "judges' score"],
  ["meanRounds", "rounds needed"],
];

/** One comparison in a line: which suite it was, and how it went. */
export function comparisonLine(comparison: CandidateComparison): string {
  const suite =
    comparison.role === "target"
      ? "On the skill's own suite"
      : "On the agent's regression suite";
  switch (comparison.status) {
    case "requested":
      return `${suite}: asked of Kriterion.`;
    case "running":
      return `${suite}: running.`;
    case "cancelled":
      return `${suite}: cancelled${comparison.code ? ` (${comparison.code})` : ""}.`;
    case "rejected":
      return `${suite}: Kriterion refused it${comparison.message ? `: ${comparison.message.replace(/\.$/, "")}` : ""}.`;
    case "completed": {
      const verdicts = comparison.verdicts;
      if (!verdicts) return `${suite}: completed.`;
      const parts = MEASURES.map(
        ([key, label]) => `${label} ${VERDICT_WORDS[verdicts[key] as Verdict]}`,
      );
      return `${suite} (${verdicts.cases} cases): ${parts.join(", ")}.`;
    }
  }
}

/** The evaluation in a sentence, for the candidate's page and list. */
export function evaluationSentence(evaluation: CandidateEvaluation): string {
  if (evaluation.status === "not_evaluated") {
    return evaluation.reason === "no_suites"
      ? "Not evaluated: neither the skill nor the agent has a suite to evaluate it on."
      : "Not evaluated: skill evolution's evaluation is off for this organization.";
  }
  if (evaluation.status === "evaluating") {
    return "Being evaluated: the trial version runs the suites against the agent's published version.";
  }
  if (!evaluation.complete) {
    return "Evaluated, but not every comparison completed: approving it means acknowledging that.";
  }
  return evaluation.meetsBar
    ? "Evaluated: it meets the organization's bar."
    : "Evaluated: it doesn't meet the organization's bar.";
}

/** Approving needs the acknowledgement when the evaluation didn't complete. */
export const needsAcknowledgement = (evaluation: CandidateEvaluation) =>
  !evaluation.complete;

/**
 * A new candidate's request from its form: the skill it improves
 * (`skill`: an ID, or empty for a new one named by its SKILL.md), the agent
 * it's for, its SKILL.md and files, and why.
 */
export function candidateFromForm(
  fields: Record<string, string | undefined>,
  keep: SkillFile[] = [],
):
  | { request: AgoraSchema<"ProposeSkillCandidateRequest"> }
  | { error: string } {
  const agentId = (fields.agentId ?? "").trim();
  if (!agentId) return { error: "Choose the agent it's for." };
  const rationale = (fields.rationale ?? "").trim();
  if (!rationale)
    return { error: "Say why: what it changes, and for which work." };
  const skillId = (fields.skillId ?? "").trim();
  const name =
    (fields.name ?? "").trim() || nameFromSkillMd(fields.skillMd ?? "");
  const files = skillFilesFromForm({ ...fields, name }, keep);
  if ("error" in files) return files;
  return {
    request: {
      ...(skillId ? { skillId } : { name: files.name }),
      agentId,
      files: files.files,
      rationale,
    },
  };
}

/** The `name` in a SKILL.md's front matter, or "". */
export function nameFromSkillMd(skillMd: string): string {
  const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(skillMd);
  const match = front && /^name:\s*(.+)$/m.exec(front[1]);
  return match ? match[1].trim().replace(/^["']|["']$/g, "") : "";
}

/**
 * Comments from a "request changes" form, one per paragraph; a paragraph
 * starting with `path:` or `path:line:` is about that file (and line).
 */
export function commentsFromText(text: string): CandidateComment[] {
  return text
    .split(/\n\s*\n/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const match = /^([\w./-]+\.\w+):(?:(\d+):)?\s*([\s\S]+)$/.exec(part);
      if (!match) return { body: part };
      const [, path, line, body] = match;
      return {
        body: body.trim(),
        path,
        ...(line ? { line: Number(line) } : {}),
      };
    });
}

/** A comment in a line, for showing a review. */
export const commentLine = (comment: CandidateComment) =>
  comment.path
    ? `${comment.path}${comment.line ? `:${comment.line}` : ""}: ${comment.body}`
    : comment.body;
