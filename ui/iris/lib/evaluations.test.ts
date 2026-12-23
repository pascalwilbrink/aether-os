import { describe, expect, it } from "vitest";

import {
  cancellationText,
  dollars,
  evaluationFromForm,
  evaluatorFieldsOf,
  evaluatorVersionFromForm,
  percent,
  resultPassed,
  STARTER_CASES,
  STARTER_RUBRIC,
  suiteCasesText,
  suiteVersionFromForm,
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
