import { describe, expect, it } from "vitest";

import {
  lastWeeks,
  points,
  qualityRow,
  sortQuality,
  successTrend,
} from "./agent-quality";

const rate = (hits: number, count: number) => ({
  count,
  value: count ? hits / count : null,
});
const compared = (id: string, hits: number, count: number) => ({
  agentVersionId: id,
  measures: { outcomes: count, successRate: rate(hits, count) },
});

describe("qualityRow", () => {
  it("keeps the latest version's regressions until a newer version is published", () => {
    const comparison = {
      version: compared("v2", 10, 30),
      against: compared("v1", 28, 30),
      verdicts: [{ measure: "successRate", verdict: "worse" as const }],
      regressions: [
        { measure: "successRate" as const },
        { measure: "firstRoundPassRate" as const },
      ],
    };
    const numbers = new Map([
      ["v1", 1],
      ["v2", 2],
    ]);
    expect(
      qualityRow({ id: "a", name: "A" }, comparison, numbers, [], 2)
        .regressions,
    ).toEqual(["successRate", "firstRoundPassRate"]);
    expect(
      qualityRow({ id: "a", name: "A" }, comparison, numbers, [], 3)
        .regressions,
    ).toEqual([]);
  });

  it("takes the latest version against the one before, with the success rate's verdict", () => {
    const row = qualityRow(
      { id: "a", name: "Triage" },
      {
        version: compared("v2", 28, 30),
        against: compared("v1", 12, 30),
        verdicts: [{ measure: "successRate", verdict: "better" }],
      },
      new Map([
        ["v1", 1],
        ["v2", 2],
      ]),
      [null, 0.9],
    );
    expect(row).toMatchObject({
      version: 2,
      against: 1,
      verdict: "better",
      outcomes: 30,
    });
    expect(row.change).toBeCloseTo(16 / 30);
  });

  it("has nothing to compare for a single version or none", () => {
    const single = qualityRow(
      { id: "a", name: "A" },
      { version: compared("v1", 3, 4), against: null, verdicts: [] },
      new Map(),
      [],
    );
    expect(single).toMatchObject({
      version: null,
      verdict: null,
      change: null,
      outcomes: 4,
    });
    expect(
      qualityRow({ id: "b", name: "B" }, null, new Map(), []),
    ).toMatchObject({
      outcomes: 0,
      successRate: null,
    });
  });
});

describe("sortQuality", () => {
  it("puts worse first, then better, the largest change first, and no outcomes last", () => {
    const row = (
      name: string,
      verdict: string | null,
      change: number | null,
      outcomes = 30,
      regressions: string[] = [],
    ) => ({ name, verdict, change, outcomes, regressions }) as never;
    expect(
      sortQuality([
        row("none", null, null, 0),
        row("small better", "better", 0.1),
        row("same", "no_clear_difference", 0.01),
        row("worse", "worse", -0.05),
        row("big better", "better", 0.3),
        row("single", null, null, 5),
        row("regressed", "no_clear_difference", 0, 30, ["successRate"]),
      ]).map((entry: { name: string }) => entry.name),
    ).toEqual([
      "regressed",
      "worse",
      "big better",
      "small better",
      "same",
      "single",
      "none",
    ]);
  });
});

describe("helpers", () => {
  it("fills the weeks and reads changes in points", () => {
    expect(
      successTrend(
        ["2026-12-14", "2026-12-21"],
        [
          {
            key: "2026-12-21",
            measures: { outcomes: 2, successRate: rate(1, 2) },
          },
        ],
      ),
    ).toEqual([null, 0.5]);
    expect(points(0.123)).toBe("+12 pts");
    expect(points(-0.03)).toBe("−3 pts");
    expect(points(0)).toBe("±0 pts");
    expect(points(null)).toBe("—");
    expect(lastWeeks(new Date("2026-12-30T00:00:00Z"), 2)).toEqual([
      "2026-12-21",
      "2026-12-28",
    ]);
  });
});
