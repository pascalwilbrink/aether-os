import { describe, expect, it } from "vitest";

import {
  parameterFields,
  parameterInput,
  parametersFrom,
  planHasProject,
  planHasSetup,
  stepLabel,
  stepName,
} from "./kits";

const SCHEMA = {
  type: "object",
  required: ["name"],
  properties: {
    name: { type: "string", title: "Name", description: "The site's name" },
    theme: { type: "string", enum: ["light", "dark"], default: "dark" },
    pages: { type: "integer", default: 3 },
    blog: { type: "boolean", default: true },
    links: { type: "array", items: { type: "string" }, default: ["a"] },
  },
};

describe("parameterFields", () => {
  it("turns the top-level properties into fields", () => {
    const fields = parameterFields(SCHEMA);
    expect(fields.map((f) => [f.name, f.kind, f.required, f.initial])).toEqual([
      ["name", "text", true, ""],
      ["theme", "choice", false, "dark"],
      ["pages", "integer", false, "3"],
      ["blog", "boolean", false, "on"],
      ["links", "json", false, '[\n  "a"\n]'],
    ]);
    expect(fields[0]).toMatchObject({
      label: "Name",
      description: "The site's name",
    });
    expect(fields[1].choices).toEqual(["light", "dark"]);
  });

  it("has none for a schema without properties", () => {
    expect(parameterFields({ type: "object" })).toEqual([]);
    expect(parameterFields(undefined)).toEqual([]);
  });
});

describe("parametersFrom", () => {
  const fields = parameterFields(SCHEMA);
  const form = (values: Record<string, string>) => (name: string) => {
    const key = Object.keys(values).find((k) => parameterInput(k) === name);
    return key ? values[key] : "";
  };

  it("reads and parses the fields, leaving empty optional ones out", () => {
    expect(
      parametersFrom(
        fields,
        form({ name: " Site ", pages: "4", links: '["x"]' }),
      ),
    ).toEqual({
      parameters: { name: "Site", pages: 4, blog: false, links: ["x"] },
    });
  });

  it("refuses what isn't valid", () => {
    expect(parametersFrom(fields, form({}))).toEqual({
      error: "Name is required.",
    });
    expect(parametersFrom(fields, form({ name: "a", pages: "1.5" }))).toEqual({
      error: "pages must be a whole number.",
    });
    expect(parametersFrom(fields, form({ name: "a", links: "[" }))).toEqual({
      error: "links isn't valid JSON.",
    });
  });
});

describe("plans", () => {
  it("says what each step makes", () => {
    expect(stepLabel({ service: "polis", type: "project" })).toBe("Project");
    expect(stepLabel({ service: "polis", type: "project-role" })).toMatch(
      /editor/,
    );
    expect(stepLabel({ service: "x", type: "y" })).toBe("x y");
    expect(stepName({ title: "Set up", name: "" })).toBe("Set up");
    expect(stepName({})).toBeNull();
  });

  it("knows whether a plan has a project and a setup task", () => {
    const steps = [{ service: "agora", type: "agent" }];
    expect(planHasProject({ projectId: null, steps })).toBe(false);
    expect(planHasProject({ projectId: "p", steps })).toBe(true);
    expect(
      planHasProject({
        projectId: null,
        steps: [{ service: "polis", type: "project" }],
      }),
    ).toBe(true);
    expect(planHasSetup({ steps })).toBe(false);
    expect(planHasSetup({ steps: [{ service: "hephaestus" }] })).toBe(true);
  });
});
