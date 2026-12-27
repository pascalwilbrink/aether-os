import { describe, expect, it } from "vitest";

import { credentialFromForm, toolServerFromForm } from "./tool-servers";

describe("toolServerFromForm", () => {
  const base = {
    name: " Docs ",
    url: " https://tools.example.com/mcp ",
    authType: "none",
    description: " Ours ",
  };

  it("builds the request", () => {
    expect(toolServerFromForm(base, { creating: true })).toEqual({
      body: {
        name: "docs",
        description: "Ours",
        url: "https://tools.example.com/mcp",
        auth: { type: "none" },
      },
    });
    expect(
      toolServerFromForm({ ...base, authType: "header" }, { creating: true }),
    ).toMatchObject({
      body: { auth: { type: "header", headerName: "Authorization" } },
    });
    expect(
      toolServerFromForm(
        { ...base, authType: "header", headerName: "X-Api-Key" },
        { creating: true },
      ),
    ).toMatchObject({
      body: { auth: { type: "header", headerName: "X-Api-Key" } },
    });
    // Editing keeps the name: it isn't checked.
    expect(
      toolServerFromForm({ ...base, name: "" }, { creating: false }),
    ).toMatchObject({
      body: { url: base.url.trim() },
    });
  });

  it.each([
    [{ ...base, name: "1docs" }, "A name is lowercase letters"],
    [{ ...base, name: "my_docs" }, "A name is lowercase letters"],
    [
      { ...base, url: "tools.example.com" },
      "The URL is the server's MCP endpoint",
    ],
    [{ ...base, url: "https://" }, "isn't a URL"],
    [{ ...base, authType: "magic" }, "Choose how Aether-os signs in"],
    [{ ...base, authType: "header", headerName: "X Api" }, "A header name is"],
  ])("refuses %o", (fields, error) => {
    const result = toolServerFromForm(fields, { creating: true });
    expect("error" in result && result.error).toContain(error);
  });
});

describe("credentialFromForm", () => {
  it("takes a whole credential", () => {
    expect(credentialFromForm(" Bearer abcdefgh ")).toEqual({
      value: "Bearer abcdefgh",
    });
    expect(credentialFromForm("short")).toMatchObject({
      error: expect.stringContaining("whole credential"),
    });
  });
});
