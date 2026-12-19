import { describe, expect, it } from "vitest";

import { sectionOfHash } from "./section-nav-state.js";

const sections = [
  { key: "brief" },
  { key: "runs", anchors: ["activity"] },
  { key: "budget" },
];

describe("sectionOfHash", () => {
  it("follows the address, to a section or to something in it", () => {
    expect(sectionOfHash("#budget", sections, "brief")).toBe("budget");
    expect(sectionOfHash("#activity", sections, "brief")).toBe("runs");
  });

  it("falls back without a hash, or with one it doesn't know", () => {
    expect(sectionOfHash("", sections, "runs")).toBe("runs");
    expect(sectionOfHash("#gone", sections, "brief")).toBe("brief");
  });
});
