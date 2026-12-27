import { describe, expect, it } from "vitest";

import {
  agentRequest,
  defaultInstructions,
  draftFromVersion,
  editPlan,
  emptyDraft,
  firstIncompleteStep,
  stepError,
  type AgentDraft,
} from "./agent-draft";

const ready = (extra: Partial<AgentDraft> = {}): AgentDraft => ({
  ...emptyDraft(),
  name: " Reviewer ",
  description: "Reviews code.",
  model: "anthropic/claude-sonnet-5-5",
  instructions: "Review pull requests.",
  ...extra,
});

describe("stepError", () => {
  it("needs a name, a model and instructions", () => {
    expect(stepError(emptyDraft(), "identity")).toBe("Give the agent a name.");
    expect(stepError(ready({ model: "" }), "configuration")).toBe(
      "Choose a model.",
    );
    expect(stepError(ready({ instructions: " " }), "configuration")).toBe(
      "Write the agent's instructions.",
    );
    expect(firstIncompleteStep(emptyDraft())).toBe("identity");
    expect(firstIncompleteStep(ready())).toBeNull();
  });
  it("checks numbers and hosts", () => {
    expect(stepError(ready({ temperature: "3" }), "configuration")).toMatch(
      /0 to 2/,
    );
    expect(stepError(ready({ maxTokens: "1.5" }), "configuration")).toMatch(
      /whole number/,
    );
    expect(
      stepError(
        ready({ networkAccess: "restricted", sandboxRequired: false }),
        "configuration",
      ),
    ).toMatch(/sandbox/);
    expect(
      stepError(
        ready({
          networkAccess: "restricted",
          sandboxRequired: true,
          allowedHosts: "api.x.com, bad host!",
        }),
        "configuration",
      ),
    ).toBe(
      '"bad" isn\'t a host name (e.g. api.example.com, or *.example.com).',
    );
  });
});

describe("defaultInstructions", () => {
  it("starts from the identity", () => {
    expect(
      defaultInstructions({
        name: "Reviewer",
        description: "Reviews code.",
        purpose: "Safe merges",
      }),
    ).toBe(
      "You are Reviewer of this organization.\n\nReviews code.\n\nYou're responsible for: Safe merges",
    );
  });
});

describe("agentRequest", () => {
  it("builds Agora's requests", () => {
    const result = agentRequest(
      ready({
        temperature: "0.3",
        capabilities: ["code-review", "code-review", " "],
        toolServers: ["github"],
        skills: [{ name: "review", version: "2" }],
        sandboxRequired: true,
        networkAccess: "restricted",
        allowedHosts: "API.github.com\n*.example.com",
        publish: false,
      }),
    );
    expect(result).toEqual({
      request: {
        agent: { name: "Reviewer", description: "Reviews code." },
        version: {
          instructions: "Review pull requests.",
          model: {
            provider: "anthropic",
            model: "claude-sonnet-5-5",
            temperature: 0.3,
          },
          capabilities: ["code-review"],
          tools: [{ name: "github", enabled: true }],
          skills: [{ name: "review", version: "2", enabled: true }],
          runtime: {
            provider: "mastra",
            executionMode: "standard",
            sandboxRequired: true,
            networkAccess: "restricted",
            allowedHosts: ["api.github.com", "*.example.com"],
          },
        },
        publish: false,
      },
    });
  });
  it("names the step with the problem", () => {
    expect(agentRequest(ready({ model: "x" }))).toEqual({
      error: "Choose a model.",
      step: "configuration",
    });
  });
});

describe("draftFromVersion", () => {
  it("starts from a version, and round-trips through agentRequest", () => {
    const version = {
      instructions: "Review.",
      model: { provider: "openai", model: "gpt-5", temperature: 0.2 },
      capabilities: ["review"],
      tools: [
        { name: "github", enabled: true },
        { name: "jira", enabled: false },
      ],
      skills: [{ name: "style", version: "3", enabled: true }],
      runtime: {
        executionMode: "coding" as const,
        sandboxRequired: true,
        networkAccess: "restricted" as const,
        allowedHosts: ["api.github.com"],
      },
    };
    const draft = draftFromVersion(
      { name: "Reviewer", description: "" },
      version,
    );
    expect(draft).toMatchObject({
      model: "openai/gpt-5",
      temperature: "0.2",
      toolServers: ["github"],
      allowedHosts: "api.github.com",
    });
    const result = agentRequest(draft);
    expect(
      "request" in result && result.request.version.runtime.allowedHosts,
    ).toEqual(["api.github.com"]);
    expect(draftFromVersion({ name: "New", description: "" }, null).model).toBe(
      "",
    );
  });
});

describe("the sandbox's settings", () => {
  const runtime = {
    executionMode: "coding" as const,
    sandboxRequired: true,
    sandboxImage: "aether-os/sandbox-php",
    sandboxMemoryMb: 4096,
    sandboxWorkspaceMb: 2048,
    maxSteps: 80,
    vocabulary: "brief" as const,
  };
  const version = {
    instructions: "Build.",
    model: { provider: "openai", model: "gpt-5" },
    capabilities: [],
    tools: [],
    skills: [],
    runtime,
    policySetVersionId: "pin-1",
  };

  it("keeps them, the steps, the vocabulary and the policy pin in the next version", () => {
    const result = agentRequest(
      draftFromVersion({ name: "Dev", description: "" }, version),
    );
    expect("request" in result && result.request.version).toMatchObject({
      runtime,
      policySetVersionId: "pin-1",
    });
  });
  it("leaves them out without a sandbox, and for the defaults", () => {
    const draft = draftFromVersion({ name: "Dev", description: "" }, version);
    const without = agentRequest({
      ...draft,
      sandboxRequired: false,
      maxSteps: "",
      vocabulary: "tools",
    });
    expect("request" in without && without.request.version.runtime).toEqual({
      provider: "mastra",
      executionMode: "coding",
      sandboxRequired: false,
    });
  });
  it("checks the numbers", () => {
    const sandbox = { sandboxRequired: true };
    expect(stepError(ready({ maxSteps: "201" }), "configuration")).toMatch(
      /1 to 200/,
    );
    expect(
      stepError(
        ready({ ...sandbox, sandboxMemoryMb: "2 GB" }),
        "configuration",
      ),
    ).toMatch(/memory/);
    expect(
      stepError(
        ready({ ...sandbox, sandboxWorkspaceMb: "8" }),
        "configuration",
      ),
    ).toMatch(/at least 16/);
  });
});

describe("editPlan", () => {
  const current = ready();
  it("renames, writes a version, or publishes the draft as needed", () => {
    expect(editPlan(current, "published", { ...current })).toBeNull();
    expect(
      editPlan(current, "published", { ...current, name: "Critic" }),
    ).toEqual({
      rename: true,
      newVersion: false,
      publishCurrent: false,
    });
    expect(
      editPlan(current, "published", {
        ...current,
        instructions: "Review well.",
      }),
    ).toEqual({
      rename: false,
      newVersion: true,
      publishCurrent: false,
    });
    expect(editPlan(current, "draft", { ...current, publish: true })).toEqual({
      rename: false,
      newVersion: false,
      publishCurrent: true,
    });
    expect(
      editPlan(current, "draft", { ...current, publish: false }),
    ).toBeNull();
    expect(editPlan(current, null, { ...current })).toMatchObject({
      newVersion: true,
    });
  });
});
