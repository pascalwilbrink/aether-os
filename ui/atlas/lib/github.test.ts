import { describe, expect, it } from "vitest";

import { connectResult, coverageLabel } from "./github";

describe("connectResult", () => {
  it("says GitHub is connected", () => {
    expect(connectResult("connected", undefined)).toEqual({
      ok: true,
      message: expect.stringContaining("connected"),
    });
  });

  it("explains each failure, and anything else generically", () => {
    expect(connectResult("failed", "installation-taken")).toEqual({
      ok: false,
      message:
        "That GitHub installation is connected to another organization already.",
    });
    expect(connectResult("failed", "something-new")).toEqual({
      ok: false,
      message: "Connecting GitHub failed. Start again.",
    });
  });

  it("shows nothing on an ordinary visit", () => {
    expect(connectResult(undefined, undefined)).toBeNull();
    expect(connectResult("other", "expired")).toBeNull();
  });
});

describe("coverageLabel", () => {
  it("describes what an installation covers", () => {
    expect(coverageLabel({ repositorySelection: "all" })).toBe(
      "all repositories",
    );
    expect(coverageLabel({ repositorySelection: "selected" })).toBe(
      "selected repositories",
    );
  });
});
