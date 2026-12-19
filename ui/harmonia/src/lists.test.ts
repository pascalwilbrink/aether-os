import { describe, expect, it } from "vitest";

import { initials, pageOf, plural, tabFrom, tintOf } from "./lists.js";

describe("pageOf", () => {
  it("pages and clamps", () => {
    expect(pageOf([1, 2, 3], 1, 2)).toEqual({ items: [3], page: 1, pages: 2 });
    expect(pageOf([1, 2, 3], 9, 2)).toEqual({ items: [3], page: 1, pages: 2 });
    expect(pageOf([], 0, 2)).toEqual({ items: [], page: 0, pages: 1 });
  });
});

describe("tintOf", () => {
  it("is stable", () => {
    expect(tintOf("d1")).toBe(tintOf("d1"));
  });
});

describe("plural", () => {
  it("counts", () => {
    expect(plural(1, "team", "teams")).toBe("1 team");
    expect(plural(2, "team", "teams")).toBe("2 teams");
  });
});

describe("tabFrom", () => {
  const tabs = [{ key: "a" }, { key: "b" }, { key: "c", soon: true }] as const;
  it("takes a built tab, else the first", () => {
    expect(tabFrom(tabs, "b")).toBe("b");
    expect(tabFrom(tabs, "c")).toBe("a");
    expect(tabFrom(tabs, undefined)).toBe("a");
  });
});

describe("initials", () => {
  it("takes the first and last words' letters", () => {
    expect(initials("Aether Systems")).toBe("AS");
    expect(initials("Alex van der Morgan")).toBe("AM");
    expect(initials("ada")).toBe("A");
    expect(initials("  ")).toBe("?");
  });
});
