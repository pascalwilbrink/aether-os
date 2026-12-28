import { describe, expect, it } from "vitest";

import {
  evaluable,
  cancellationText,
  dollars,
  comparisonFromForm,
  comparisonSentence,
  evaluationFromForm,
  evaluatorFieldsOf,
  evaluatorVersionFromForm,
  percent,
  resultPassed,
  STARTER_CASES,
  STARTER_RUBRIC,
  suiteCasesText,
  suiteVersionFromForm,
  fromTasksSummary,
  suiteFromTasksOf,
  taskIdsIn,
} from "./evaluations";

describe("evaluatorVersionFromForm", () => {
  const base = { rubric: " Judge it. ", model: "anthropic/claude-haiku-5-5" };

  it("builds the request, with the optional settings", () => {
    expect(evaluatorVersionFromForm(base)).toEqual({
      request: {
        rubric: "Judge it.",
        model: { provider: "anthropic", model: "claude-haiku-5-5" },
        passThreshold: 0.7,
      },
    });
    expect(
      evaluatorVersionFromForm({
        ...base,
        temperature: "0",
        maxTokens: "500",
        passThreshold: "0.8",
      }),
    ).toEqual({
      request: {
        rubric: "Judge it.",
        model: {
          provider: "anthropic",
          model: "claude-haiku-5-5",
          temperature: 0,
          maxTokens: 500,
        },
        passThreshold: 0.8,
      },
    });
  });

  it("refuses what Kriterion would", () => {
    expect(evaluatorVersionFromForm({ ...base, rubric: " " })).toEqual({
      error: "Write the judge's rubric.",
    });
    expect(evaluatorVersionFromForm({ ...base, model: "" })).toEqual({
      error: "Choose the judge's model.",
    });
    expect(evaluatorVersionFromForm({ ...base, passThreshold: "2" })).toEqual({
      error: "The pass threshold is a score from 0 to 1.",
    });
    expect(evaluatorVersionFromForm({ ...base, maxTokens: "0" })).toEqual({
      error: "Max tokens is a whole number from 1 to 32,000.",
    });
  });

  it("round-trips a version, and starts a first one from the starter rubric", () => {
    const version = {
      rubric: "Judge it.",
      model: { provider: "openai", model: "gpt", temperature: 0.2 },
      passThreshold: 0.5,
    };
    expect(
      evaluatorVersionFromForm(evaluatorFieldsOf(version as never)),
    ).toEqual({ request: version });
    expect(evaluatorFieldsOf(undefined)).toMatchObject({
      rubric: STARTER_RUBRIC,
      model: "",
      passThreshold: "0.7",
    });
  });
});

describe("suiteVersionFromForm", () => {
  it("takes the cases as JSON, starting from the starter", () => {
    expect(suiteVersionFromForm({ cases: suiteCasesText(undefined) })).toEqual({
      request: { cases: STARTER_CASES },
    });
  });

  it("says what's wrong with the cases", () => {
    const cases = (list: unknown) =>
      suiteVersionFromForm({ cases: JSON.stringify(list) });
    const [first] = STARTER_CASES;
    expect(suiteVersionFromForm({ cases: "[" })).toMatchObject({
      error: expect.stringMatching(/^The cases aren't valid JSON/),
    });
    expect(cases([])).toEqual({
      error: "The cases are a JSON list with at least one case.",
    });
    expect(cases([{ ...first, key: "-x" }])).toMatchObject({
      error: expect.stringMatching(/^Case 1 needs a key/),
    });
    expect(cases([first, first])).toEqual({
      error: "Two cases have the key summary.",
    });
    expect(cases([{ ...first, acceptanceCriteria: [] }])).toMatchObject({
      error: expect.stringMatching(/^summary needs at least one/),
    });
    expect(
      cases([
        {
          ...first,
          acceptanceCriteria: [
            { key: "k", description: "d", check: { type: "manual" } },
          ],
        },
      ]),
    ).toMatchObject({ error: expect.stringMatching(/manual check/) });
  });
});

describe("evaluationFromForm", () => {
  const base = {
    suite: "suite-1@2",
    agentVersion: "agent-1@version-1",
    serviceAccountId: "sa-1",
  };

  it("builds the request", () => {
    expect(
      evaluationFromForm({ ...base, repetitions: "3", maxCostUsd: "$12.50" }),
    ).toEqual({
      request: {
        suiteId: "suite-1",
        suiteVersion: 2,
        agentId: "agent-1",
        agentVersionId: "version-1",
        serviceAccountId: "sa-1",
        repetitions: 3,
        maxCostUsd: "12.50",
      },
    });
    expect(evaluationFromForm({ ...base, suite: "suite-1" })).toEqual({
      request: {
        suiteId: "suite-1",
        agentId: "agent-1",
        agentVersionId: "version-1",
        serviceAccountId: "sa-1",
        repetitions: 1,
      },
    });
  });

  it("asks for what's missing", () => {
    expect(evaluationFromForm({ ...base, suite: "" })).toEqual({
      error: "Choose a suite.",
    });
    expect(evaluationFromForm({ ...base, agentVersion: "agent-1" })).toEqual({
      error: "Choose the agent version to evaluate.",
    });
    expect(evaluationFromForm({ ...base, serviceAccountId: "" })).toEqual({
      error: "Choose the service account its tasks run as.",
    });
    expect(evaluationFromForm({ ...base, repetitions: "6" })).toEqual({
      error: "Repetitions are a whole number from 1 to 5.",
    });
    expect(evaluationFromForm({ ...base, maxCostUsd: "lots" })).toEqual({
      error: "The cost limit is an amount in dollars, e.g. 5 or 12.50.",
    });
  });
});

describe("formatting", () => {
  it("formats rates, dollars and why an evaluation stopped", () => {
    expect(percent(0.833)).toBe("83%");
    expect(percent(null)).toBe("–");
    expect(dollars("1.234500")).toBe("$1.23");
    expect(dollars("0.000420")).toBe("$0.0004");
    expect(dollars(null)).toBe("–");
    expect(resultPassed("awaiting_review")).toBe(true);
    expect(resultPassed("failed")).toBe(false);
    const evaluation = { maxCostUsd: "5.00", cancellation: null };
    expect(cancellationText(evaluation as never)).toBeNull();
    expect(
      cancellationText({
        ...evaluation,
        cancellation: { reason: "cost_limit" },
      } as never),
    ).toBe("Stopped at its cost limit ($5.00).");
    expect(
      cancellationText({
        ...evaluation,
        cancellation: { reason: "requested" },
      } as never),
    ).toBe("Cancelled by a person.");
  });
});

describe("comparisonFromForm", () => {
  const base = {
    suite: "s1",
    baselineVersion: "a1@v1",
    candidateVersion: "a1@v2",
    serviceAccountId: "sa1",
  };

  it("makes a comparison of two versions of one agent", () => {
    expect(
      comparisonFromForm({ ...base, repetitions: "2", maxCostUsd: "4" }),
    ).toEqual({
      request: {
        suiteId: "s1",
        agentId: "a1",
        baselineAgentVersionId: "v1",
        candidateAgentVersionId: "v2",
        serviceAccountId: "sa1",
        repetitions: 2,
        maxCostUsd: "4",
      },
    });
  });

  it("refuses the same version, two agents, or a version missing", () => {
    expect(comparisonFromForm({ ...base, candidateVersion: "a1@v1" })).toEqual({
      error: "Choose two different versions.",
    });
    expect(comparisonFromForm({ ...base, candidateVersion: "a2@v3" })).toEqual({
      error: "Compare two versions of the same agent.",
    });
    expect(comparisonFromForm({ ...base, baselineVersion: "" })).toEqual({
      error: "Choose the version to compare against.",
    });
    expect(comparisonFromForm({ ...base, serviceAccountId: "" })).toEqual({
      error: "Choose the service account its tasks run as.",
    });
  });
});

describe("comparisonSentence", () => {
  const rate = {
    verdict: "better" as const,
    cases: 6,
    baseline: 0.5,
    candidate: 1,
    candidateWins: 3,
    baselineWins: 0,
    ties: 3,
    pValue: 0.25,
  };

  it("says what the candidate did against the baseline", () => {
    expect(comparisonSentence("passRate", rate, "Version 8", "version 7")).toBe(
      "Version 8 passes more often than version 7: 100% against 50% (6 cases).",
    );
    expect(
      comparisonSentence(
        "meanRounds",
        {
          verdict: "worse",
          cases: 7,
          baseline: 1.2,
          candidate: 2,
          difference: 0.8,
          low: 0.3,
          high: 1.3,
        },
        "Version 8",
        "version 7",
      ),
    ).toBe(
      "Version 8 needs more rounds than version 7: 2.0 against 1.2 (7 cases).",
    );
  });

  it("says when it can't tell", () => {
    expect(
      comparisonSentence(
        "firstRoundPassRate",
        { ...rate, verdict: "no_clear_difference" },
        "Version 8",
        "version 7",
      ),
    ).toBe(
      "No clear difference in how often they pass on the first round: 100% against 50% (6 cases).",
    );
    expect(
      comparisonSentence(
        "meanJudgeScore",
        {
          verdict: "too_few",
          cases: 1,
          baseline: null,
          candidate: 0.9,
          difference: null,
          low: null,
          high: null,
        },
        "Version 8",
        "version 7",
      ),
    ).toBe(
      "Too few cases to tell the judges' scores: 90% against – (1 case); it takes at least 6.",
    );
  });
});

describe("evaluable", () => {
  it("takes published and deprecated versions, and drafts on trial", () => {
    expect(evaluable({ status: "published", trial: null })).toBe(true);
    expect(evaluable({ status: "deprecated" })).toBe(true);
    expect(evaluable({ status: "draft", trial: null })).toBe(false);
    expect(evaluable({ status: "draft", trial: { status: "closed" } })).toBe(
      false,
    );
    expect(evaluable({ status: "draft", trial: { status: "open" } })).toBe(
      true,
    );
  });
});

describe("suite versions from tasks", () => {
  const a = "0193a1b2-c3d4-7e5f-8a9b-000000000001";
  const b = "0193a1b2-c3d4-7e5f-8a9b-000000000002";
  const org = "0193a1b2-c3d4-7e5f-8a9b-0000000000aa";

  it("finds task IDs in IDs and task pages' addresses, once each", () => {
    expect(
      taskIdsIn(
        `${a}, https://iris/orgs/${org}/projects/${org}/tasks/${b}\n${a.toUpperCase()}`,
      ),
    ).toEqual([a, b]);
  });

  it("builds the request, and refuses none or too many", () => {
    expect(
      suiteFromTasksOf({ taskIds: a, exclude: b, keepCases: "on" }),
    ).toEqual({ request: { taskIds: [a], exclude: [b], keepCases: true } });
    expect(suiteFromTasksOf({ taskIds: a })).toEqual({
      request: { taskIds: [a], keepCases: false },
    });
    expect(suiteFromTasksOf({ taskIds: "none" })).toHaveProperty("error");
  });

  it("says what it made and why tasks were skipped", () => {
    expect(
      fromTasksSummary({
        version: { version: 3, cases: [{}, {}] },
        used: [{ taskId: a, caseKey: `task-${a}` }],
        skipped: [{ taskId: b, reason: "repository" }],
      } as never),
    ).toEqual({
      notice: "Version 3 saved with 2 cases, 1 made from a task; 1 skipped.",
      skipped: [`${b}: it worked in a repository`],
    });
  });
});
