import { describe, expect, it } from "vitest";

import {
  fieldValuesOf,
  parameterFields,
  parametersFromJson,
  parametersOf,
} from "./scaffold-parameters";

const schema = {
  type: "object",
  required: ["name"],
  properties: {
    name: { type: "string", title: "Feature name", description: "PascalCase" },
    layer: {
      type: "string",
      enum: ["controller", "service"],
      default: "service",
    },
    count: { type: "integer", default: 2 },
    tests: { type: "boolean", default: true },
    extra: { type: "object", default: { a: 1 } },
  },
};

describe("parameterFields", () => {
  it("makes a field of each top-level property, in order", () => {
    const fields = parameterFields(schema);
    expect(fields.map((f) => [f.name, f.kind, f.required, f.initial])).toEqual([
      ["name", "text", true, ""],
      ["layer", "choice", false, "service"],
      ["count", "integer", false, "2"],
      ["tests", "boolean", false, "on"],
      ["extra", "json", false, '{\n  "a": 1\n}'],
    ]);
    expect(fields[0]).toMatchObject({
      label: "Feature name",
      description: "PascalCase",
    });
    expect(fields[1].choices).toEqual(["controller", "service"]);
  });

  it("is none without properties", () => {
    expect(parameterFields(undefined)).toEqual([]);
    expect(parameterFields({ type: "object" })).toEqual([]);
  });
});

describe("parametersOf", () => {
  const fields = parameterFields(schema);

  it("reads the fields back, leaving empty optional ones to their defaults", () => {
    expect(
      parametersOf(fields, {
        name: " Invoice ",
        layer: "",
        count: "3",
        tests: "",
        extra: '{"b":2}',
      }),
    ).toEqual({
      parameters: { name: "Invoice", count: 3, tests: false, extra: { b: 2 } },
    });
  });

  it("refuses a missing required field, a bad number and bad JSON", () => {
    expect(parametersOf(fields, {})).toEqual({
      error: "Feature name is required.",
    });
    expect(parametersOf(fields, { name: "A", count: "2.5" })).toEqual({
      error: "count must be a whole number.",
    });
    expect(parametersOf(fields, { name: "A", extra: "{" })).toEqual({
      error: "extra isn't valid JSON.",
    });
  });

  it("keeps a template's placeholder whatever the field's type", () => {
    expect(
      parametersOf(fields, { name: "{{feature}}", count: "{{ count }}" }, true),
    ).toEqual({
      parameters: { name: "{{feature}}", count: "{{ count }}", tests: false },
    });
    expect(parametersOf(fields, { name: "A", count: "{{count}}" })).toEqual({
      error: "count must be a whole number.",
    });
  });
});

describe("fieldValuesOf", () => {
  const fields = parameterFields(schema);

  it("starts from chosen parameters, else the defaults, and names the ones it doesn't know", () => {
    expect(
      fieldValuesOf(fields, { name: "Invoice", tests: false, other: 1 }),
    ).toEqual({
      values: {
        name: "Invoice",
        layer: "service",
        count: "2",
        tests: "",
        extra: '{\n  "a": 1\n}',
      },
      unknown: ["other"],
    });
  });
});

describe("parametersFromJson", () => {
  it("is an object, empty for no text, null otherwise", () => {
    expect(parametersFromJson('{"a":1}')).toEqual({ a: 1 });
    expect(parametersFromJson("  ")).toEqual({});
    expect(parametersFromJson("[1]")).toBeNull();
    expect(parametersFromJson("{")).toBeNull();
  });
});
