import { describe, expect, it } from "vitest";

import {
  candidateActions,
  candidateFromForm,
  commentLine,
  commentsFromText,
  comparisonLine,
  evaluationSentence,
  nameFromSkillMd,
} from "./skill-candidates";

const skillMd =
  "---\nname: code-review\ndescription: Reviews a change\n---\n\n# Review\n";

describe("candidateActions", () => {
  it("offers what each status allows", () => {
    expect(candidateActions({ status: "ready" })).toEqual({
      approve: true,
      reject: true,
      requestChanges: true,
      revise: false,
      withdraw: true,
    });
    expect(candidateActions({ status: "below_bar" }).approve).toBe(false);
    expect(candidateActions({ status: "below_bar" }).reject).toBe(true);
    expect(candidateActions({ status: "changes_requested" }).revise).toBe(true);
    expect(candidateActions({ status: "approved" }).withdraw).toBe(false);
    expect(candidateActions({ status: "evaluating" }).withdraw).toBe(true);
  });
});

describe("evaluationSentence and comparisonLine", () => {
  const base = {
    reason: null,
    meetsBar: null,
    complete: false,
    comparisons: [],
  };
  it("says how it was evaluated", () => {
    expect(
      evaluationSentence({
        ...base,
        status: "not_evaluated",
        reason: "disabled",
      }),
    ).toContain("off");
    expect(
      evaluationSentence({
        ...base,
        status: "not_evaluated",
        reason: "no_suites",
      }),
    ).toContain("suite");
    expect(
      evaluationSentence({
        ...base,
        status: "evaluated",
        complete: true,
        meetsBar: true,
      }),
    ).toContain("meets");
    expect(evaluationSentence({ ...base, status: "evaluated" })).toContain(
      "acknowledging",
    );
  });

  it("puts a comparison's verdicts in words", () => {
    expect(
      comparisonLine({
        role: "target",
        suiteId: "s",
        comparisonId: "c",
        status: "completed",
        code: null,
        message: null,
        verdicts: {
          cases: 12,
          passRate: "better",
          firstRoundPassRate: "no_clear_difference",
          meanJudgeScore: "too_few",
          meanRounds: "worse",
        },
      }),
    ).toBe(
      "On the skill's own suite (12 cases): pass rate better, first-round pass rate no clear difference, judges' score too few cases to tell, rounds needed worse.",
    );
    expect(
      comparisonLine({
        role: "regression",
        suiteId: "s",
        comparisonId: null,
        status: "rejected",
        code: "SUITE_ARCHIVED",
        message: "The suite is archived.",
        verdicts: null,
      }),
    ).toBe(
      "On the agent's regression suite: Kriterion refused it: The suite is archived.",
    );
  });
});

describe("candidateFromForm", () => {
  it("names a new skill from its SKILL.md, or a version of an existing one", () => {
    expect(nameFromSkillMd(skillMd)).toBe("code-review");
    expect(
      candidateFromForm({ agentId: "a", rationale: "Why", skillMd }),
    ).toEqual({
      request: {
        name: "code-review",
        agentId: "a",
        files: [{ path: "SKILL.md", content: skillMd }],
        rationale: "Why",
      },
    });
    const version = candidateFromForm({
      agentId: "a",
      rationale: "Why",
      skillMd,
      skillId: "s",
    });
    expect("request" in version && version.request).toMatchObject({
      skillId: "s",
    });
    expect("request" in version && "name" in version.request).toBe(false);
  });

  it("asks for the agent and why", () => {
    expect(candidateFromForm({ rationale: "x", skillMd })).toEqual({
      error: "Choose the agent it's for.",
    });
    expect(candidateFromForm({ agentId: "a", skillMd })).toHaveProperty(
      "error",
    );
  });
});

describe("commentsFromText", () => {
  it("takes a paragraph per comment, about a file and line when it starts so", () => {
    const comments = commentsFromText(
      "Say which tests.\n\nSKILL.md:3: Too vague.\n\nscripts/run.sh: Don't curl.",
    );
    expect(comments).toEqual([
      { body: "Say which tests." },
      { body: "Too vague.", path: "SKILL.md", line: 3 },
      { body: "Don't curl.", path: "scripts/run.sh" },
    ]);
    expect(comments.map(commentLine)).toEqual([
      "Say which tests.",
      "SKILL.md:3: Too vague.",
      "scripts/run.sh: Don't curl.",
    ]);
  });
});
