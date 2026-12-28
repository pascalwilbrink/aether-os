import { describe, expect, it } from "vitest";

import { reauthenticationOf } from "./reauthentication";

/** Shaped like `ApiError` (`lib/api/http.ts`). */
class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    detail: string,
    readonly problems: unknown[] = [],
    readonly maxAge?: number,
  ) {
    super(detail);
  }
}

describe("reauthenticationOf", () => {
  it("sends people to sign in again, back to the page", () => {
    const state = reauthenticationOf(
      new ApiError(401, "REAUTHENTICATION_REQUIRED", "Sign in again", [], 300),
      "/orgs/o/settings",
    );
    expect(state?.reauthenticate).toBe(
      "/auth/reauthenticate?returnTo=%2Forgs%2Fo%2Fsettings&maxAge=300",
    );
    expect(state?.error).toContain("5 minutes");
  });

  it("leaves other errors and other sites alone", () => {
    expect(
      reauthenticationOf(new ApiError(403, "FORBIDDEN", "no"), "/"),
    ).toBeNull();
    expect(reauthenticationOf(new Error("boom"), "/")).toBeNull();
    expect(
      reauthenticationOf(
        new ApiError(401, "REAUTHENTICATION_REQUIRED", "again"),
        "//evil.example",
      )?.reauthenticate,
    ).toBe("/auth/reauthenticate?returnTo=%2F&maxAge=300");
  });
});
