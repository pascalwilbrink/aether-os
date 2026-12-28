import { describe, expect, it } from "vitest";

import type { Model } from "./api";
import {
  canPublish,
  fieldsOf,
  formatPrice,
  isRoutine,
  modelChoices,
  routineIdOf,
  versionFromForm,
  versionStatusLabel,
} from "./agents";

const base = {
  instructions: " Fix bugs. ",
  model: "anthropic/claude-sonnet-5-5",
};

describe("versionFromForm", () => {
  it("builds the request from the form, with defaults", () => {
    expect(versionFromForm(base)).toEqual({
      body: {
        instructions: "Fix bugs.",
        model: { provider: "anthropic", model: "claude-sonnet-5-5" },
        capabilities: [],
        tools: [],
        skills: [],
        runtime: {
          provider: "mastra",
          executionMode: "standard",
          sandboxRequired: false,
        },
      },
    });
  });

  it("reads the optional settings", () => {
    const result = versionFromForm({
      ...base,
      temperature: "0.3",
      maxTokens: "2000",
      capabilities: "code, chat,code,",
      executionMode: "coding",
      sandboxRequired: "on",
      runtimeProvider: "local",
      "tool:docs": "on",
      "toolNames:docs": "lookup, search lookup",
      "tool:seshat": "on",
      "tool:off": "",
      "skill:code-review": "on",
      "skillVersion:code-review": "2",
    });
    expect(result).toEqual({
      body: {
        instructions: "Fix bugs.",
        model: {
          provider: "anthropic",
          model: "claude-sonnet-5-5",
          temperature: 0.3,
          maxTokens: 2000,
        },
        capabilities: ["code", "chat"],
        tools: [
          { name: "docs", enabled: true, tools: ["lookup", "search"] },
          { name: "seshat", enabled: true },
        ],
        skills: [{ name: "code-review", version: "2", enabled: true }],
        runtime: {
          provider: "local",
          executionMode: "coding",
          sandboxRequired: true,
        },
      },
    });
  });

  it.each([
    [{ ...base, instructions: " " }, "Write the agent's instructions."],
    [{ ...base, model: "" }, "Choose a model."],
    [{ ...base, model: "claude-sonnet-5-5" }, "Choose a model."],
    [{ ...base, model: "anthropic/" }, "Choose a model."],
    [{ ...base, temperature: "3" }, "Temperature is a number from 0 to 2."],
    [{ ...base, temperature: "warm" }, "Temperature is a number from 0 to 2."],
    [{ ...base, maxTokens: "1.5" }, "Max tokens is a whole number above 0."],
    [{ ...base, maxTokens: "0" }, "Max tokens is a whole number above 0."],
    [
      { ...base, "tool:docs": "on", "toolNames:docs": "a/b" },
      '"a/b" isn\'t a tool name (letters, digits, _ . and -).',
    ],
    [{ ...base, "skill:a": "on" }, "Choose a version of a."],
  ])("refuses %o", (fields, error) => {
    expect(versionFromForm(fields)).toEqual({ error });
  });
});

describe("versions", () => {
  it("publishes only drafts", () => {
    expect(canPublish({ status: "draft" })).toBe(true);
    expect(canPublish({ status: "published" })).toBe(false);
    expect(canPublish({ status: "deprecated" })).toBe(false);
    expect(versionStatusLabel("deprecated")).toBe("Deprecated");
  });
});

describe("fieldsOf", () => {
  it("gives a first version's defaults", () => {
    expect(
      versionFromForm({
        ...fieldsOf(undefined),
        instructions: "Hi.",
        model: "anthropic/m",
      }),
    ).toEqual({
      body: expect.objectContaining({
        model: { provider: "anthropic", model: "m" },
        runtime: {
          provider: "mastra",
          executionMode: "standard",
          sandboxRequired: false,
        },
      }),
    });
  });

  it("round-trips a version through the form", () => {
    const version = {
      instructions: "Fix bugs.",
      model: {
        provider: "openai",
        model: "gpt",
        temperature: 0.5,
        maxTokens: 100,
      },
      capabilities: ["code", "chat"],
      tools: [
        { name: "docs", enabled: true, tools: ["lookup"] },
        { name: "seshat", enabled: true },
      ],
      skills: [{ name: "review", version: "3", enabled: true }],
      runtime: {
        provider: "local",
        executionMode: "coding" as const,
        sandboxRequired: true,
      },
    };
    expect(versionFromForm(fieldsOf(version as never))).toEqual({
      body: version,
    });

    // A restricted network and its hosts round-trip too.
    const restricted = {
      ...version,
      runtime: {
        ...version.runtime,
        networkAccess: "restricted" as const,
        allowedHosts: ["api.example.com", "*.cdn.test"],
      },
    };
    expect(versionFromForm(fieldsOf(restricted as never))).toEqual({
      body: restricted,
    });

    // So does a policy pin (Themis), as a routine version's does.
    const pinned = { ...version, policySetVersionId: "pin-1" };
    expect(versionFromForm(fieldsOf(pinned as never))).toEqual({
      body: pinned,
    });
    expect(
      versionFromForm({
        ...fieldsOf(restricted as never),
        allowedHosts: "API.example.com, ok.test\nnot a host",
      }),
    ).toEqual({
      error:
        '"not" isn\'t a host name (e.g. api.example.com, or *.example.com).',
    });
  });
});

describe("routine versions", () => {
  const owner = "0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
  const routine = {
    ...base,
    engine: "routine",
    routineId:
      "https://api.anthropic.com/v1/claude_code/routines/trig_01Abc/fire",
    temperature: "0.2",
    // Left over from a version that had them: a routine takes none.
    "tool:docs": "on",
    sandboxRequired: "on",
    networkAccess: "restricted",
    allowedHosts: "not a host",
  };

  it("runs on the signed-in person's routine, without tools, skills or a sandbox, with its policy pin", () => {
    expect(
      versionFromForm({ ...routine, policySetVersionId: "pin-1" }, owner),
    ).toEqual({
      body: {
        instructions: "Fix bugs.",
        model: {
          provider: "anthropic",
          model: "claude-sonnet-5-5",
          temperature: 0.2,
        },
        capabilities: [],
        tools: [],
        skills: [],
        runtime: {
          provider: "mastra",
          executionMode: "standard",
          sandboxRequired: false,
          engine: "routine",
          routine: { routineId: "trig_01Abc", ownerUserId: owner },
        },
        policySetVersionId: "pin-1",
      },
    });
  });

  it("needs the routine's ID and a person", () => {
    expect(versionFromForm({ ...routine, routineId: "nope" }, owner)).toEqual({
      error:
        "Give the routine's ID (trig_…), from its API trigger in claude.ai.",
    });
    expect(versionFromForm(routine)).toEqual({
      error: "Only a person can write a routine version.",
    });
  });

  it("round-trips through the form", () => {
    const result = versionFromForm(routine, owner);
    if ("error" in result) throw new Error(result.error);
    const version = result.body as never;
    expect(isRoutine(version)).toBe(true);
    expect(fieldsOf(version)).toMatchObject({
      engine: "routine",
      routineId: "trig_01Abc",
    });
    expect(versionFromForm(fieldsOf(version), owner)).toEqual(result);
    expect(isRoutine(undefined)).toBe(false);
  });

  it("finds the ID in a trigger URL or on its own", () => {
    expect(routineIdOf(" trig_XYZ9 ")).toBe("trig_XYZ9");
    expect(routineIdOf("…/routines/trig_a1/fire")).toBe("trig_a1");
    expect(routineIdOf("trig_")).toBeNull();
  });
});

const model = (
  provider: string,
  id: string,
  name: string,
  input: string | null,
): Model => ({
  id: `${provider}-${id}`,
  provider,
  model: id,
  kind: "chat",
  name,
  status: "active",
  contextWindow: null,
  maxOutputTokens: null,
  price: input
    ? {
        id: "price",
        modelId: `${provider}-${id}`,
        effectiveFrom: "2026-11-01T00:00:00.000Z",
        inputPerMTok: input,
        outputPerMTok: "10.000000",
        cacheReadPerMTok: null,
        cacheWritePerMTok: null,
        longContext: null,
        createdBy: "aether-os",
        createdAt: "2026-11-01T00:00:00.000Z",
      }
    : null,
  version: 1,
  createdAt: "2026-11-01T00:00:00.000Z",
  updatedAt: "2026-11-01T00:00:00.000Z",
});

describe("modelChoices", () => {
  const models = [
    model("openai", "gpt-test", "GPT test", null),
    model("anthropic", "claude-sonnet-5-5", "Claude Sonnet 5.5", "2.000000"),
    model("anthropic", "claude-haiku-5-5", "Claude Haiku 5.5", "0.100000"),
  ];

  it("groups models by provider, with their prices", () => {
    expect(modelChoices(models, "anthropic/claude-sonnet-5-5")).toEqual({
      groups: [
        {
          provider: "anthropic",
          label: "Anthropic",
          options: [
            {
              value: "anthropic/claude-sonnet-5-5",
              label: "Claude Sonnet 5.5 · $2 / $10 per M tokens",
            },
            {
              value: "anthropic/claude-haiku-5-5",
              label: "Claude Haiku 5.5 · $0.1 / $10 per M tokens",
            },
          ],
        },
        {
          provider: "openai",
          label: "OpenAI",
          options: [{ value: "openai/gpt-test", label: "GPT test" }],
        },
      ],
      unavailable: null,
    });
  });

  it("says when the starting model can't be chosen any more", () => {
    expect(modelChoices(models, "anthropic/claude-opus-4-1").unavailable).toBe(
      "anthropic/claude-opus-4-1",
    );
    expect(modelChoices(models, "").unavailable).toBeNull();
    expect(modelChoices([], "").groups).toEqual([]);
  });

  it("offers the Ollama server's models, and keeps a version's that it no longer lists", () => {
    const choices = modelChoices([], "ollama/llama3.2:latest", ["qwen3:8b"]);
    expect(choices.unavailable).toBeNull();
    expect(choices.groups).toEqual([
      {
        provider: "ollama",
        label: "Ollama (your server)",
        options: [
          { value: "ollama/qwen3:8b", label: "qwen3:8b · unpriced" },
          {
            value: "ollama/llama3.2:latest",
            label: "llama3.2:latest · unpriced",
          },
        ],
      },
    ]);
  });

  it("writes prices as people read them", () => {
    expect(formatPrice("2.000000")).toBe("2");
    expect(formatPrice("0.125000")).toBe("0.125");
    expect(formatPrice("40")).toBe("40");
  });
});
