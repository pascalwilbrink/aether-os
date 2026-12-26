import { describe, expect, it } from "vitest";

import type { CatalogStarterKit, CatalogTemplate } from "./api";
import {
  scaffoldFromForm,
  scaffoldOptions,
  scaffoldSummary,
} from "./scaffolds";

const item = (
  name: string,
  latest: string | null,
  status: "active" | "archived" = "active",
) =>
  ({
    name,
    displayName: name,
    description: `About ${name}`,
    status,
    latestVersion: latest ? { id: `${name}-id`, version: latest } : null,
  }) as unknown as CatalogTemplate & CatalogStarterKit;

describe("scaffoldOptions", () => {
  it("offers published, active templates and kits", () => {
    expect(
      scaffoldOptions(
        [item("laravel-feature", "1.2.0"), item("draft-only", null)],
        [item("slidev", "2.0.0"), item("old", "1.0.0", "archived")],
      ).map((option) => option.label),
    ).toEqual([
      "laravel-feature (template laravel-feature@1.2.0)",
      "slidev (starter kit slidev@2.0.0)",
    ]);
  });

  it("offers the shared catalog's after the organization's, unless it has its own of the name", () => {
    expect(
      scaffoldOptions([item("laravel-feature", "1.2.0")], [], {
        templates: [item("laravel-feature", "1.0.0"), item("readme", "1.0.0")],
        kits: [item("slidev", "1.0.0"), item("draft-only", null)],
      }).map((option) => option.label),
    ).toEqual([
      "laravel-feature (template laravel-feature@1.2.0)",
      "readme (shared template readme@1.0.0)",
      "slidev (shared starter kit slidev@1.0.0)",
    ]);
  });
});

describe("scaffoldFromForm", () => {
  it("is nothing without a version", () => {
    expect(scaffoldFromForm({ scaffoldParameters: "{}" })).toEqual({});
  });

  it("takes the parameters as JSON and a relative path", () => {
    expect(
      scaffoldFromForm({
        scaffoldVersionId: "v1",
        scaffoldParameters: '{"name":"Invoice"}',
        scaffoldPath: "/app/",
      }),
    ).toEqual({
      scaffold: {
        templateVersionId: "v1",
        parameters: { name: "Invoice" },
        path: "app",
      },
    });
  });

  it("refuses what isn't an object or a safe path", () => {
    expect(
      scaffoldFromForm({ scaffoldVersionId: "v1", scaffoldParameters: "[1]" }),
    ).toHaveProperty("error");
    expect(
      scaffoldFromForm({ scaffoldVersionId: "v1", scaffoldParameters: "{" }),
    ).toHaveProperty("error");
    expect(
      scaffoldFromForm({ scaffoldVersionId: "v1", scaffoldPath: "a/../b" }),
    ).toHaveProperty("error");
  });
});

describe("scaffoldSummary", () => {
  it("says what was written", () => {
    expect(
      scaffoldSummary({
        directory: "/workspace/repo",
        fileId: "f",
        sha256: "s",
        written: ["a", "b"],
        skipped: ["c"],
        replaced: [],
        commitSha: "abcdef1234567890",
        alreadyApplied: false,
      }),
    ).toBe(
      "2 written, 1 left as they were in /workspace/repo, committed abcdef123456",
    );
  });
});
