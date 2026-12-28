import { describe, expect, it } from "vitest";

import { linePath, plotPoints } from "./charts.js";

describe("plotPoints", () => {
  it("spreads the periods across the width and maps 0..1 to the height, upside down", () => {
    expect(plotPoints([0, 0.5, 1], 100, 50)).toEqual([
      { x: 0, y: 50 },
      { x: 50, y: 25 },
      { x: 100, y: 0 },
    ]);
  });

  it("keeps a missing value missing, clamps the rest, and centres a single one", () => {
    expect(plotPoints([null, 2], 10, 10)).toEqual([null, { x: 10, y: 0 }]);
    expect(plotPoints([0.5], 100, 10)).toEqual([{ x: 50, y: 5 }]);
  });
});

describe("linePath", () => {
  it("breaks the line where a value is missing", () => {
    expect(
      linePath([{ x: 0, y: 0 }, { x: 1, y: 1 }, null, { x: 3, y: 3 }]),
    ).toBe("M0.0 0.0L1.0 1.0M3.0 3.0");
    expect(linePath([null])).toBe("");
  });
});
