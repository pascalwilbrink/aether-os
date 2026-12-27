import { describe, expect, it } from "vitest";

import {
  filterModels,
  modelRows,
  modelTotals,
  price,
  providerRows,
  tokens,
  usd,
} from "./models";

const model = (
  id: string,
  provider: string,
  name: string,
  status: "active" | "deprecated" | "retired" = "active",
) => ({
  id,
  name,
  provider,
  model: name.toLowerCase().replace(/ /g, "-"),
  kind: "chat" as const,
  status,
  contextWindow: 200000,
  maxOutputTokens: 8192,
  price: { inputPerMTok: "3.000000", outputPerMTok: "15.000000" },
});

const models = [
  model("m2", "openai", "GPT Big"),
  model("m1", "anthropic", "Claude Sonnet"),
  model("m3", "anthropic", "Claude Old", "deprecated"),
];

const rows = modelRows(
  models,
  [{ group: "anthropic/claude-sonnet", modelCalls: 3, costUsd: "1.5" }],
  [
    { group: "anthropic/claude-sonnet", modelCalls: 30, costUsd: "12.25" },
    { group: "openai/gpt-big", modelCalls: 2, costUsd: null },
  ],
  [
    {
      agentId: "a1",
      name: "Reviewer",
      provider: "anthropic",
      model: "claude-sonnet",
    },
  ],
);

describe("modelRows", () => {
  it("joins usage and agents, active first by provider", () => {
    expect(
      rows.map((r) => [
        r.name,
        r.costToday,
        r.costMonth,
        r.callsMonth,
        r.agents.length,
      ]),
    ).toEqual([
      ["Claude Sonnet", 1.5, 12.25, 30, 1],
      ["GPT Big", null, null, 2, 0],
      ["Claude Old", null, null, 0, 0],
    ]);
  });
});

describe("filterModels", () => {
  it("searches and filters", () => {
    expect(filterModels(rows, "gpt", "all", "all").map((r) => r.id)).toEqual([
      "m2",
    ]);
    expect(
      filterModels(rows, "", "anthropic", "active").map((r) => r.id),
    ).toEqual(["m1"]);
    expect(
      filterModels(rows, "", "all", "deprecated").map((r) => r.id),
    ).toEqual(["m3"]);
  });
});

describe("providerRows", () => {
  it("says which key each provider's calls use", () => {
    const providers = providerRows(
      [
        {
          provider: "anthropic",
          scope: "organization",
          hint: "…a1b2",
          baseUrl: null,
          updatedAt: "2026-01-01T00:00:00Z",
        },
        {
          provider: "openai",
          scope: "agent",
          hint: "…zz",
          baseUrl: null,
          updatedAt: "2026-01-01T00:00:00Z",
        },
      ],
      models,
    );
    expect(providers.slice(0, 2)).toEqual([
      {
        provider: "anthropic",
        models: 1,
        key: {
          kind: "organization",
          hint: "…a1b2",
          baseUrl: null,
          updatedAt: "2026-01-01T00:00:00Z",
        },
        agentKeys: 0,
      },
      {
        provider: "openai",
        models: 1,
        key: { kind: "platform" },
        agentKeys: 1,
      },
    ]);
    expect(modelTotals(rows, providers)).toEqual({
      active: 2,
      ownKeys: 1,
      costToday: 1.5,
      costMonth: 12.25,
    });
  });
});

describe("formatting", () => {
  it("formats money, tokens and prices", () => {
    expect(usd(4.8234)).toBe("$4.82");
    expect(usd(0.0031)).toBe("$0.0031");
    expect(usd(null)).toBe("—");
    expect(tokens(200000)).toBe("200K");
    expect(tokens(1000000)).toBe("1M");
    expect(tokens(8193)).toBe("8,193");
    expect(price("3.000000")).toBe("$3");
    expect(price("0.250000")).toBe("$0.25");
  });
});
