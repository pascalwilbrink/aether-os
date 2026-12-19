import { describe, expect, it } from "vitest";

import { tabOfHash } from "./section-tabs-state.js";

const tabs = [
  { key: "brief" },
  { key: "runs", anchors: ["activity"] },
  { key: "budget" },
];

describe("tabOfHash", () => {
  it("follows the address, to a tab or to something in it", () => {
    expect(tabOfHash("#budget", tabs, "brief")).toBe("budget");
    expect(tabOfHash("#activity", tabs, "brief")).toBe("runs");
  });

  it("falls back without a hash, or with one it doesn't know", () => {
    expect(tabOfHash("", tabs, "runs")).toBe("runs");
    expect(tabOfHash("#gone", tabs, "brief")).toBe("brief");
  });
});
