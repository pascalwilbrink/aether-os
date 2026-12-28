import { describe, expect, it } from "vitest";

import type { SkillEvolutionSettings, SkillExtraction } from "./api/agora";
import {
  extractionCosts,
  curatorProblems,
  extractionsThisWeek,
  settingsFromForm,
} from "./skill-evolution";

const reader = (values: Record<string, string>) => (name: string) =>
  values[name] ?? "";

describe("settingsFromForm", () => {
  it("needs a project and a service account to turn it on", () => {
    expect(settingsFromForm(reader({ enabled: "on", projectId: "p" }))).toEqual(
      {
        error: expect.stringContaining("learning project"),
      },
    );
  });

  it("builds the request", () => {
    expect(
      settingsFromForm(
        reader({
          enabled: "on",
          projectId: "p",
          serviceAccountId: "s",
          curatorTemplateId: "t",
          bar: "improvement",
          repetitions: "2",
          maxRevisions: "3",
          maxEvaluationCostUsd: "2.50",
          extractStruggling: "on",
          maxExtractionsPerWeek: "5",
          strugglingBelowPercent: "40",
        }),
      ),
    ).toEqual({
      request: {
        enabled: true,
        projectId: "p",
        serviceAccountId: "s",
        curatorTemplateId: "t",
        bar: "improvement",
        repetitions: 2,
        maxRevisions: 3,
        maxEvaluationCostUsd: "2.50",
        extractFrom: ["struggling"],
        maxExtractionsPerWeek: 5,
        strugglingBelow: 0.4,
      },
    });
    expect(settingsFromForm(reader({}))).toEqual({
      request: {
        enabled: false,
        projectId: null,
        serviceAccountId: null,
        curatorTemplateId: null,
        bar: "no_regression",
        maxEvaluationCostUsd: null,
        extractFrom: [],
      },
    });
  });

  it("refuses numbers out of range and odd dollars", () => {
    expect(settingsFromForm(reader({ repetitions: "9" }))).toEqual({
      error: "Repetitions must be a whole number from 1 to 5.",
    });
    expect(settingsFromForm(reader({ maxEvaluationCostUsd: "$3" }))).toEqual({
      error: expect.stringContaining("dollars"),
    });
  });
});

describe("extractionsThisWeek", () => {
  const at = (createdAt: string, status: SkillExtraction["status"]) =>
    ({ createdAt, status }) as SkillExtraction;
  it("counts the last seven days by status", () => {
    expect(
      extractionsThisWeek(
        [
          at("2026-12-27T10:00:00Z", "succeeded"),
          at("2026-12-26T10:00:00Z", "failed"),
          at("2026-12-28T09:00:00Z", "running"),
          at("2026-12-01T10:00:00Z", "succeeded"),
        ],
        new Date("2026-12-28T12:00:00Z"),
      ),
    ).toEqual({ total: 3, succeeded: 1, failed: 1, going: 1 });
  });
});

describe("curatorProblems", () => {
  const settings = (over: Partial<SkillEvolutionSettings>) =>
    ({
      enabled: true,
      curatorTemplateId: "t",
      ...over,
    }) as SkillEvolutionSettings;
  it("says what's missing", () => {
    expect(curatorProblems(settings({}))).toEqual([]);
    expect(curatorProblems(settings({ enabled: false }))[0]).toContain("off");
    expect(curatorProblems(settings({ curatorTemplateId: null }))[0]).toContain(
      "curator template",
    );
  });
});

describe("signals in the settings", () => {
  it("refuses a struggling threshold over half", () => {
    expect(settingsFromForm(reader({ strugglingBelowPercent: "60" }))).toEqual({
      error: expect.stringContaining("from 5 to 50"),
    });
  });
});

describe("extractionCosts", () => {
  const now = new Date("2026-12-28T12:00:00Z");
  const extraction = (id: string, taskId: string | null, createdAt: string) =>
    ({ id, taskId, createdAt }) as SkillExtraction;

  it("adds this week's costs exactly, marks unpriced calls, and skips older ones", () => {
    const { byExtraction, weekUsd, weekPartial } = extractionCosts(
      [
        extraction("a", "t1", "2026-12-27T00:00:00Z"),
        extraction("b", "t2", "2026-12-26T00:00:00Z"),
        extraction("c", null, "2026-12-28T00:00:00Z"),
        extraction("d", "t4", "2026-12-01T00:00:00Z"),
        extraction("e", "t5", "2026-12-27T00:00:00Z"),
      ],
      [
        { group: "t1", modelCalls: 3, costUsd: "0.1" },
        { group: "t2", modelCalls: 2, costUsd: "0.200001" },
        { group: "t4", modelCalls: 1, costUsd: "5" },
      ],
      now,
    );
    expect(Object.fromEntries(byExtraction)).toEqual({
      a: "0.1",
      b: "0.200001",
      c: null,
      d: "5",
      e: "0",
    });
    expect(weekUsd).toBe("0.300001");
    expect(weekPartial).toBe(false);

    const unpriced = extractionCosts(
      [extraction("a", "t1", "2026-12-27T00:00:00Z")],
      [{ group: "t1", modelCalls: 2, costUsd: null }],
      now,
    );
    expect(unpriced.byExtraction.get("a")).toBe("unpriced");
    expect(unpriced.weekUsd).toBe("0");
    expect(unpriced.weekPartial).toBe(true);
  });
});
