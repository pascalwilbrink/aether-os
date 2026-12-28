import { describe, expect, it } from "vitest";

import {
  failureReasonLabel,
  formatDuration,
  lastWeeks,
  percent,
  publishMarkers,
  rateWithInterval,
  verdictSentence,
  weekOf,
  weeklyTrend,
  type OutcomeMeasures,
  type Rate,
  regressionSentence,
  skillVersionRows,
} from "./outcomes";

const rate = (hits: number, count: number, low = 0, high = 1): Rate => ({
  hits,
  count,
  value: count ? hits / count : null,
  low: count ? low : null,
  high: count ? high : null,
});

describe("weeks", () => {
  it("keys a date by its ISO week's Monday, in UTC", () => {
    expect(weekOf(new Date("2026-12-28T10:00:00Z"))).toBe("2026-12-28");
    expect(weekOf(new Date("2027-01-03T23:59:00Z"))).toBe("2026-12-28");
    expect(weekOf(new Date("2026-12-27T08:00:00Z"))).toBe("2026-12-21");
  });

  it("lists the last weeks oldest first", () => {
    expect(lastWeeks(new Date("2026-12-30T00:00:00Z"), 3)).toEqual([
      "2026-12-14",
      "2026-12-21",
      "2026-12-28",
    ]);
  });
});

describe("weeklyTrend", () => {
  it("fills the weeks without outcomes with nothing", () => {
    const measures = {
      outcomes: 30,
      successRate: rate(24, 30),
      firstRoundPassRate: rate(15, 30),
    } as OutcomeMeasures;
    expect(
      weeklyTrend(
        ["2026-12-14", "2026-12-21"],
        [{ key: "2026-12-21", measures }],
        ["successRate", "firstRoundPassRate"],
      ),
    ).toEqual({
      counts: [0, 30],
      values: { successRate: [null, 0.8], firstRoundPassRate: [null, 0.5] },
    });
  });
});

describe("publishMarkers", () => {
  it("marks the versions published within the weeks", () => {
    expect(
      publishMarkers(
        ["2026-12-14", "2026-12-21"],
        [
          { version: 3, publishedAt: "2026-12-23T12:00:00Z" },
          { version: 2, publishedAt: "2026-11-01T00:00:00Z" },
          { version: 4, publishedAt: null },
        ],
      ),
    ).toEqual([{ index: 1, label: "v3" }]);
  });
});

describe("rates", () => {
  it("reads as a percentage, with its count and interval", () => {
    expect(percent(rate(1, 3))).toBe("33%");
    expect(percent(rate(0, 0))).toBe("–");
    expect(rateWithInterval(rate(81, 263, 0.2553, 0.3662))).toBe(
      "31% (n = 263, 26–37%)",
    );
    expect(rateWithInterval(rate(0, 0))).toBe("no outcomes");
  });
});

describe("verdictSentence", () => {
  const version = { number: 7, rate: rate(94, 112) };
  const against = { number: 6, rate: rate(99, 140) };

  it("says which version does better, with the figures", () => {
    expect(verdictSentence("successRate", "better", version, against)).toBe(
      "Version 7 succeeds more often than version 6: 84% (n = 112) against 71% (n = 140).",
    );
    expect(verdictSentence("rejectionRate", "worse", version, against)).toBe(
      "Version 7 has its results rejected more often than version 6: 84% (n = 112) against 71% (n = 140).",
    );
  });

  it("says when there's no clear difference, or too few to tell", () => {
    expect(
      verdictSentence("ratedGood", "no_clear_difference", version, against),
    ).toBe(
      "Rated good: no clear difference between version 7 and version 6, 84% (n = 112) against 71% (n = 140).",
    );
    expect(
      verdictSentence(
        "mergedRate",
        "too_few",
        { number: 7, rate: rate(3, 4) },
        against,
      ),
    ).toBe(
      "Merged pull requests: too few outcomes to tell (n = 4 against 140; 20 each are needed).",
    );
  });
});

describe("labels", () => {
  it("names failure reasons and durations", () => {
    expect(failureReasonLabel("timeout")).toBe("Timed out");
    expect(failureReasonLabel("sandbox_lost")).toBe("sandbox lost");
    expect(formatDuration(42)).toBe("42 s");
    expect(formatDuration(240)).toBe("4 min");
    expect(formatDuration(9000)).toBe("2.5 h");
    expect(formatDuration(null)).toBe("–");
  });
});

describe("regressionSentence", () => {
  it("says what got worse, with the figures from when it was found", () => {
    expect(
      regressionSentence(
        {
          measure: "successRate",
          version: { hits: 10, count: 30 },
          previous: { hits: 28, count: 30 },
          detectedAt: "2026-12-28T10:00:00.000Z",
        },
        3,
        2,
      ),
    ).toContain(
      "Found on 2026-12-28: version 3 succeeds less often than version 2, 33% (n = 30) against 93% (n = 30).",
    );
  });
});

describe("skillVersionRows", () => {
  const measures = (outcomes: number) =>
    ({ outcomes }) as unknown as Parameters<
      typeof skillVersionRows
    >[0][number]["measures"];

  it("puts the newest version first and the outcomes without it last", () => {
    const rows = skillVersionRows(
      [
        { key: "deploying@2", measures: measures(4) },
        { key: null, measures: measures(2) },
        { key: "deploying@10", measures: measures(1) },
        { key: "other@1", measures: measures(9) },
      ],
      "deploying",
    );
    expect(rows.map((row) => row.label)).toEqual([
      "Version 10",
      "Version 2",
      "Without it",
    ]);
  });

  it("leaves out an empty group without it", () => {
    expect(
      skillVersionRows([{ key: null, measures: measures(0) }], "deploying"),
    ).toEqual([]);
  });
});
