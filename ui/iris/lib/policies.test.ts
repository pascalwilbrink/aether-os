import { describe, expect, it } from "vitest";

import {
  modulesOf,
  pinChoices,
  policyFieldsOf,
  policyVersionFromForm,
  problemLine,
  STARTER_MODULES,
} from "./policies";

const entry = { path: "tool_call.rego", content: "package policy.tool_call" };

describe("policyVersionFromForm", () => {
  it("builds the request from the editor's modules and the params", () => {
    expect(
      policyVersionFromForm({
        modules: JSON.stringify([
          { ...entry, path: " tool_call.rego " },
          { path: "", content: "  " },
        ]),
        params: '{"denied": ["shell"]}',
      }),
    ).toEqual({
      request: { modules: [entry], params: { denied: ["shell"] } },
    });
    expect(
      policyVersionFromForm({ modules: JSON.stringify([entry]), params: "" }),
    ).toEqual({ request: { modules: [entry], params: {} } });
  });

  it("refuses what Themis would", () => {
    const form = (modules: unknown[], params = "{}") =>
      policyVersionFromForm({ modules: JSON.stringify(modules), params });
    expect(form([])).toEqual({ error: "Write at least one module." });
    expect(form([{ ...entry, path: "../x.rego" }])).toEqual({
      error:
        '"../x.rego" isn\'t a module path: letters, digits, _ and -, folders with /, ending in .rego.',
    });
    expect(form([entry, entry])).toEqual({
      error: "Two modules are called tool_call.rego.",
    });
    expect(form([{ path: "a.rego", content: " " }])).toEqual({
      error: "a.rego is empty.",
    });
    expect(form([entry], "[1]")).toEqual({
      error: 'Params are a JSON object, e.g. {"denied": []}.',
    });
    expect(form([entry], "{")).toEqual({
      error: "Params aren't valid JSON.",
    });
  });

  it("round-trips a version through the form, and starts a first one from the starter", () => {
    const version = { modules: [entry], params: { a: 1 } };
    expect(policyVersionFromForm(policyFieldsOf(version))).toEqual({
      request: version,
    });
    expect(modulesOf(policyFieldsOf(undefined).modules)).toEqual(
      STARTER_MODULES,
    );
    expect(modulesOf("not json")).toEqual([]);
  });
});

describe("problemLine", () => {
  it("says where and what", () => {
    expect(
      problemLine({
        stage: "compile",
        message: "rego_parse_error",
        path: "a.rego",
        row: 3,
      }),
    ).toBe("Compiling · a.rego:3: rego_parse_error");
    expect(
      problemLine({
        stage: "test",
        message: "1 failed",
        path: null,
        row: null,
      }),
    ).toBe("Tests: 1 failed");
  });
});

describe("pinChoices", () => {
  const set = (overrides: object) => ({
    id: "s",
    organizationId: "o",
    scope: "agent" as const,
    projectId: null,
    name: "No shell",
    description: "",
    status: "active" as const,
    publishedVersionId: "v1",
    version: 1,
    createdBy: "u",
    createdAt: "",
    updatedAt: "",
    ...overrides,
  });

  it("offers active agent sets' published versions, and keeps the current pin", () => {
    const sets = [
      set({}),
      set({ id: "o", scope: "organization", publishedVersionId: "v2" }),
      set({ id: "a", status: "archived", publishedVersionId: "v3" }),
      set({ id: "d", publishedVersionId: null }),
    ];
    expect(pinChoices(sets, null)).toEqual([
      { value: "v1", label: "No shell" },
    ]);
    expect(pinChoices(sets, "v1")).toHaveLength(1);
    expect(pinChoices(sets, "old")).toEqual([
      { value: "v1", label: "No shell" },
      { value: "old", label: "The current pin (no longer published)" },
    ]);
  });
});
