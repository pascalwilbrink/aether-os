import { describe, expect, it } from "vitest";

import { newProjectFrom } from "./new-project";

const fields = {
  name: " Web app ",
  slug: "web-app",
  description: " For customers ",
  departmentId: "",
};

describe("newProjectFrom", () => {
  it("trims the fields and takes no department when none is chosen", () => {
    expect(newProjectFrom(fields)).toEqual({
      project: {
        name: "Web app",
        slug: "web-app",
        description: "For customers",
        departmentId: null,
      },
    });
  });

  it("keeps the department chosen", () => {
    expect(newProjectFrom({ ...fields, departmentId: "d-1" })).toMatchObject({
      project: { departmentId: "d-1" },
    });
  });

  it("refuses a missing name, a bad slug and text that's too long", () => {
    expect(newProjectFrom({ ...fields, name: "  " })).toEqual({
      error: "Give the project a name.",
    });
    for (const slug of ["ab", "Web-app", "web--app", "-web", "a".repeat(64)]) {
      expect(newProjectFrom({ ...fields, slug })).toHaveProperty("error");
    }
    expect(newProjectFrom({ ...fields, name: "a".repeat(201) })).toHaveProperty(
      "error",
    );
    expect(
      newProjectFrom({ ...fields, description: "a".repeat(2001) }),
    ).toHaveProperty("error");
  });
});
