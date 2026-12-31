import { describe, expect, it } from "vitest";

import type { KnowledgeCategory } from "./api/episteme";
import {
  categoryTree,
  fieldsFrom,
  keyFromLabel,
  reviewRulesSummary,
  totalResources,
  type FieldRow,
} from "./taxonomy";

const category = (
  id: string,
  name: string,
  parentId: string | null = null,
  resourceCount = 0,
): KnowledgeCategory => ({
  id,
  name,
  parentId,
  description: null,
  resourceCount,
  createdAt: "2026-12-25T00:00:00.000Z",
  updatedAt: "2026-12-25T00:00:00.000Z",
  version: 1,
});

const row = (patch: Partial<FieldRow>): FieldRow => ({
  key: "",
  label: "",
  type: "text",
  required: false,
  options: "",
  description: "",
  ...patch,
});

describe("taxonomy", () => {
  it("builds the two-level tree by name, counting children's resources", () => {
    const tree = categoryTree([
      category("h", "Hiring", "p", 2),
      category("p", "People", null, 1),
      category("f", "Finance"),
      category("b", "Benefits", "p", 3),
    ]);
    expect(tree.map((node) => node.category.name)).toEqual([
      "Finance",
      "People",
    ]);
    expect(tree[1].children.map((child) => child.name)).toEqual([
      "Benefits",
      "Hiring",
    ]);
    expect(totalResources(tree[1])).toBe(6);
  });

  it("makes keys from labels", () => {
    expect(keyFromLabel("Effective from")).toBe("effectiveFrom");
    expect(keyFromLabel("  2nd reviewer's name ")).toBe("ndReviewerSName");
    expect(keyFromLabel("Régulation ID")).toBe("regulationId");
  });

  it("checks the field rows", () => {
    expect(
      fieldsFrom(
        JSON.stringify([
          row({ label: "Effective from", type: "date", required: true }),
          row({ label: "Risk", type: "select", options: "low, high, low" }),
          row({}),
        ]),
      ),
    ).toEqual({
      fields: [
        {
          key: "effectiveFrom",
          label: "Effective from",
          description: null,
          type: "date",
          required: true,
          options: null,
        },
        {
          key: "risk",
          label: "Risk",
          description: null,
          type: "select",
          required: false,
          options: ["low", "high"],
        },
      ],
    });
    expect(
      fieldsFrom(JSON.stringify([row({ label: "Risk", type: "select" })])),
    ).toEqual({
      error: "Field 1 is a list: give its choices, separated by commas.",
    });
    expect(
      fieldsFrom(
        JSON.stringify([
          row({ label: "A", key: "a" }),
          row({ label: "B", key: "a" }),
        ]),
      ),
    ).toEqual({
      error: 'Two fields have the key "a".',
    });
    expect(
      fieldsFrom(JSON.stringify([row({ key: "Bad", label: "X" })])),
    ).toHaveProperty("error");
    expect(fieldsFrom("nope")).toHaveProperty("error");
  });
});

describe("reviewRulesSummary", () => {
  it("says the rules in words", () => {
    expect(
      reviewRulesSummary({
        approvalsRequired: 1,
        authorMayApprove: true,
        agentsMayDraft: true,
      }),
    ).toBe("One approval; agents may draft.");
    expect(
      reviewRulesSummary({
        approvalsRequired: 2,
        authorMayApprove: false,
        agentsMayDraft: false,
      }),
    ).toBe("Two approvals, not the author's; agents may not draft.");
    expect(
      reviewRulesSummary({
        approvalsRequired: 0,
        authorMayApprove: false,
        agentsMayDraft: true,
      }),
    ).toBe("Published when submitted; agents may draft.");
  });
});
