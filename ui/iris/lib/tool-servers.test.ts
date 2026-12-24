import { describe, expect, it } from "vitest";

import { toolFieldsOf, toolsFromForm } from "./tool-servers";

describe("tools on the version form", () => {
  it("round-trips a version's enabled tools", () => {
    const tools = [
      { name: "docs", enabled: true, tools: ["lookup", "search"] },
      { name: "seshat", enabled: true },
    ];
    expect(
      toolsFromForm(toolFieldsOf([...tools, { name: "old", enabled: false }])),
    ).toEqual({ tools });
  });

  it("takes all of a server's tools when none are named", () => {
    expect(
      toolsFromForm({ "tool:docs": "on", "toolNames:docs": " , " }),
    ).toEqual({
      tools: [{ name: "docs", enabled: true }],
    });
    expect(toolsFromForm({ "toolNames:docs": "lookup" })).toEqual({
      tools: [],
    });
  });
});
