import { describe, expect, it } from "vitest";

import { showArchived } from "./projects";

describe("project helpers", () => {
  it("shows archived projects only when asked", () => {
    expect(showArchived(undefined)).toBe(false);
    expect(showArchived("all")).toBe(true);
  });
});
