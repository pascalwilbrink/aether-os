import { describe, expect, it } from "vitest";

import {
  modelFrom,
  modelValue,
  packageFrom,
  shareRecipient,
  shareStatusLabel,
  zipEntries,
  parameterFields,
  parameterInput,
  parametersFrom,
  planHasProject,
  planHasSetup,
  repositoryNameFor,
  stepLabel,
  stepName,
  templateTypeOf,
  versionActions,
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

describe("modelFrom", () => {
  it("reads provider/model back, the model keeping its own slashes", () => {
    expect(modelFrom(" ollama/llama3 ")).toEqual({
      modelProvider: "ollama",
      model: "llama3",
    });
    expect(modelFrom("openrouter/meta/llama")).toEqual({
      modelProvider: "openrouter",
      model: "meta/llama",
    });
    expect(modelFrom("")).toBeNull();
    expect(modelFrom("/llama3")).toBeNull();
    expect(modelFrom("ollama/")).toBeNull();
  });
});

describe("a kit's model", () => {
  const schema = {
    type: "object",
    required: ["agentName", "modelProvider", "model"],
    properties: {
      agentName: { type: "string" },
      modelProvider: { type: "string" },
      model: { type: "string" },
    },
  };
  const fields = parameterFields(schema);
  const form = (values: Record<string, string>) => (name: string) =>
    values[name] ?? "";

  it("asks for modelProvider and model as one choice", () => {
    expect(fields.map((f) => [f.name, f.kind, f.required])).toEqual([
      ["agentName", "text", true],
      ["model", "model", true],
    ]);
    expect(
      parameterFields({
        type: "object",
        properties: {
          modelProvider: { type: "string", default: "ollama" },
          model: { type: "string", default: "llama3" },
        },
      })[0].initial,
    ).toBe(modelValue("ollama", "llama3"));
    // Only both: a lone model stays a text field.
    expect(
      parameterFields({
        type: "object",
        properties: { model: { type: "string" } },
      })[0].kind,
    ).toBe("text");
  });

  it("reads the choice back as both parameters", () => {
    expect(
      parametersFrom(
        fields,
        form({
          [parameterInput("agentName")]: "Ada",
          [parameterInput("model")]: "ollama/library/llama3",
        }),
      ),
    ).toEqual({
      parameters: {
        agentName: "Ada",
        modelProvider: "ollama",
        model: "library/llama3",
      },
    });
    expect(
      parametersFrom(fields, form({ [parameterInput("agentName")]: "Ada" })),
    ).toEqual({ error: "Model is required." });
    expect(
      parametersFrom(
        fields,
        form({
          [parameterInput("agentName")]: "Ada",
          [parameterInput("model")]: "llama3",
        }),
      ),
    ).toEqual({ error: "Choose a model." });
  });
});

describe("plans", () => {
  it("says what each step makes", () => {
    expect(stepLabel({ service: "polis", type: "project" })).toBe("Project");
    expect(stepLabel({ service: "polis", type: "project-role" })).toMatch(
      /editor/,
    );
    expect(stepLabel({ service: "agora", type: "skill" })).toMatch(/Skill/);
    expect(stepLabel({ service: "themis", type: "policy-set" })).toMatch(
      /Policy set/,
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
    expect(
      planHasSetup({ steps: [{ service: "hephaestus", type: "task" }] }),
    ).toBe(true);
    expect(
      planHasSetup({
        steps: [{ service: "hephaestus", type: "task-template" }],
      }),
    ).toBe(false);
  });

  it("suggests a new repository's name from the project's slug", () => {
    const project = {
      service: "polis",
      type: "project",
      request: { name: "Shop", slug: "shop" },
    };
    expect(
      repositoryNameFor({ source: { name: "kit" }, steps: [project] }),
    ).toBe("shop");
    expect(repositoryNameFor({ source: { name: "my kit" }, steps: [] })).toBe(
      "my-kit",
    );
  });
});

describe("packageFrom", () => {
  const text = (value: string) => new TextEncoder().encode(value);

  it("drops the folder's name, keeps text as text and the rest as base64", () => {
    const result = packageFrom([
      { path: "site/templates/index.md.hbs", bytes: text("# {{title}}") },
      { path: "site/archeion.yaml", bytes: text("kind: Template") },
      { path: "site/assets/logo.png", bytes: new Uint8Array([0xff, 0xd8]) },
      { path: "site/.DS_Store", bytes: text("x") },
      { path: "site/.git", bytes: text("x") },
    ]);
    expect(result).toEqual({
      files: [
        { path: "archeion.yaml", content: "kind: Template", encoding: "utf8" },
        { path: "assets/logo.png", content: "/9g=", encoding: "base64" },
        {
          path: "templates/index.md.hbs",
          content: "# {{title}}",
          encoding: "utf8",
        },
      ],
    });
  });

  it("takes files chosen one by one as they are", () => {
    expect(packageFrom([{ path: "archeion.yaml", bytes: text("a") }])).toEqual({
      files: [{ path: "archeion.yaml", content: "a", encoding: "utf8" }],
    });
  });

  it("refuses nothing, a folder without a manifest at its root, and too much", () => {
    expect(packageFrom([])).toEqual({ error: "Choose the package's folder." });
    expect(
      packageFrom([{ path: "kits/site/archeion.yaml", bytes: text("a") }]),
    ).toMatchObject({ error: expect.stringContaining("no archeion.yaml") });
    expect(
      packageFrom([
        { path: "p/archeion.yaml", bytes: new Uint8Array(11 * 1024 * 1024) },
      ]),
    ).toEqual({ error: "A package is at most 10 MiB." });
  });
});

describe("templateTypeOf", () => {
  it("is resource when the spec has a resource", () => {
    expect(
      templateTypeOf(
        "kind: Template\nspec:\n  parameters:\n    schema: s.json\n  resource:\n    service: kairos\n",
      ),
    ).toBe("resource");
    expect(
      templateTypeOf(
        "spec:\n    # four spaces\n    resource: { service: x }\n",
      ),
    ).toBe("resource");
  });

  it("is files otherwise, a nested resource key included", () => {
    expect(
      templateTypeOf(
        "spec:\n  files:\n    source: templates/\n    resource: no\nresource: no\n",
      ),
    ).toBe("files");
    expect(templateTypeOf("kind: Template\n")).toBe("files");
  });
});

describe("versionActions", () => {
  it("publishes drafts and deprecates published versions", () => {
    expect(versionActions("draft")).toEqual(["publish"]);
    expect(versionActions("published")).toEqual(["deprecate"]);
    expect(versionActions("deprecated")).toEqual([]);
  });
});

describe("zipEntries", () => {
  it("leaves out folders and a Mac's __MACOSX, for packageFrom to read", () => {
    const bytes = new Uint8Array([1]);
    const entries = zipEntries({
      "site/": new Uint8Array(),
      "site/archeion.yaml": bytes,
      "site/templates/": new Uint8Array(),
      "site/templates/a.hbs": bytes,
      "__MACOSX/site/._archeion.yaml": bytes,
    });
    expect(entries.map((e) => e.path)).toEqual([
      "site/archeion.yaml",
      "site/templates/a.hbs",
    ]);
    const made = packageFrom(entries);
    expect("files" in made && made.files.map((f) => f.path)).toEqual([
      "archeion.yaml",
      "templates/a.hbs",
    ]);
  });
});

describe("shareRecipient", () => {
  const own = "0193a1b2-0000-7000-8000-000000000001";

  it("takes another organization's ID", () => {
    expect(
      shareRecipient(" 0193A1B2-0000-7000-8000-000000000002 ", own),
    ).toEqual({ organizationId: "0193a1b2-0000-7000-8000-000000000002" });
  });

  it("refuses anything else, and the organization itself", () => {
    expect(shareRecipient("acme", own)).toHaveProperty("error");
    expect(shareRecipient(own.toUpperCase(), own)).toHaveProperty("error");
  });

  it("names each status", () => {
    expect(shareStatusLabel("offered")).toMatch(/waiting/);
    expect(shareStatusLabel("revoked")).toBe("Revoked");
  });
});
