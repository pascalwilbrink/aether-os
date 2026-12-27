import { describe, expect, it } from "vitest";

import {
  currentStep,
  invitationRows,
  invitationsError,
  kitRepositoryFrom,
  mayOpen,
  modelKeyError,
  namedError,
  slugify,
  stepToShow,
  structureError,
  structureRequest,
  type Onboarding,
} from "./onboarding";

const onboarding = (
  nextStep: Onboarding["nextStep"],
  statuses: Partial<Record<keyof Onboarding["steps"], string>>,
) =>
  ({
    nextStep,
    steps: Object.fromEntries(
      [
        "organization",
        "structure",
        "modelKey",
        "github",
        "project",
        "invitations",
      ].map((key) => [
        key,
        { status: statuses[key as keyof Onboarding["steps"]] ?? "pending" },
      ]),
    ),
  }) as unknown as Onboarding;

describe("which step to show", () => {
  it("starts with the organization, before there's an onboarding", () => {
    expect(currentStep(null)).toBe("organization");
    expect(stepToShow(null, "review")).toBe("organization");
  });

  it("goes on with Initium's next step, and opens earlier ones", () => {
    const halfway = onboarding("project", {
      organization: "done",
      structure: "skipped",
    });
    expect(stepToShow(halfway, undefined)).toBe("project");
    expect(stepToShow(halfway, "structure")).toBe("structure");
    expect(stepToShow(halfway, "invitations")).toBe("project");
    expect(stepToShow(halfway, "nonsense")).toBe("project");
    expect(mayOpen(halfway, "review")).toBe(false);
  });

  it("ends with the review", () => {
    expect(currentStep(onboarding(null, {}))).toBe("review");
  });
});

describe("names and slugs", () => {
  it("makes slugs as Initium does", () => {
    expect(slugify("  Café & Co. ")).toBe("cafe-co");
    expect(slugify("!!")).toBe("");
  });

  it("refuses a missing name and a slug Polis would refuse", () => {
    expect(namedError("project", { name: " ", slug: "abc" })).toMatch(/name/);
    expect(namedError("project", { name: "AI", slug: "ai" })).toMatch(/slug/);
    expect(namedError("project", { name: "A", slug: "a--b" })).toMatch(/slug/);
    expect(namedError("project", { name: "Web", slug: "web" })).toBeNull();
  });
});

describe("structure", () => {
  const row = (key: string, name: string) => ({
    key,
    name,
    slug: slugify(name),
  });

  it("leaves out empty rows, and departments teams can't be in any more", () => {
    const request = structureRequest(
      [row("a", "Engineering"), row("b", " ")],
      [{ ...row("c", "Platform"), departmentKeys: ["a", "b"] }],
    );
    expect(request.departments.map((d) => d.key)).toEqual(["a"]);
    expect(request.teams[0].departmentKeys).toEqual(["a"]);
    expect(structureError(request)).toBeNull();
  });

  it("wants something, without repeated slugs", () => {
    expect(structureError(structureRequest([], []))).toMatch(/skip/);
    expect(
      structureError(
        structureRequest([row("a", "Sales"), row("b", "sales")], []),
      ),
    ).toMatch(/Two departments/);
  });
});

describe("colleagues", () => {
  const person = (name: string, email: string) => ({
    name,
    email,
    role: "member" as const,
    departmentKeys: [],
  });

  it("leaves out empty rows and checks the rest", () => {
    const rows = invitationRows([
      person("Ada", " Ada@Example.com "),
      person("", ""),
    ]);
    expect(rows).toEqual([person("Ada", "ada@example.com")]);
    expect(invitationsError(rows)).toBeNull();
    expect(invitationsError([])).toMatch(/skip/);
    expect(invitationsError([person("Ada", "ada")])).toMatch(/valid/);
    expect(invitationsError([...rows, ...rows])).toMatch(/twice/);
  });
});

describe("the model key", () => {
  it("needs a key, or a URL for Ollama", () => {
    expect(modelKeyError({ provider: "openai", apiKey: "" })).toMatch(/key/);
    expect(
      modelKeyError({ provider: "openai", apiKey: "12345678" }),
    ).toBeNull();
    expect(modelKeyError({ provider: "ollama", baseUrl: "nope" })).toMatch(
      /URL/,
    );
    expect(
      modelKeyError({ provider: "ollama", baseUrl: "http://localhost:11434" }),
    ).toBeNull();
  });
});

describe("the kit's repository", () => {
  it("is none, one of the organization's, or a new one with a name GitHub takes", () => {
    expect(kitRepositoryFrom("", "new", "", true)).toEqual({
      repositoryId: null,
      newRepository: null,
    });
    expect(kitRepositoryFrom("r-1", "new", "site", true)).toEqual({
      repositoryId: "r-1",
      newRepository: null,
    });
    expect(kitRepositoryFrom("new", "new", " site.v2 ", false)).toEqual({
      repositoryId: null,
      newRepository: { name: "site.v2", private: false },
    });
    expect(kitRepositoryFrom("new", "new", "my site", true)).toHaveProperty(
      "error",
    );
    expect(kitRepositoryFrom("new", "new", "", true)).toHaveProperty("error");
  });
});
