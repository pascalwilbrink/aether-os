import { describe, expect, it } from "vitest";

import type { ApiKey } from "./api/pistis";
import { apiKeyRequestFrom, isExpired, sortedKeys } from "./api-keys";

const NOW = new Date("2026-12-24T12:00:00.000Z");

const key = (
  id: string,
  createdAt: string,
  expiresAt: string | null,
): ApiKey => ({
  id,
  serviceAccountId: "sa",
  name: id,
  prefix: `aos_${id}`,
  expiresAt,
  lastUsedAt: null,
  createdBy: "u",
  createdAt,
});

describe("apiKeyRequestFrom", () => {
  it("sets the expiry that many days from now", () => {
    expect(apiKeyRequestFrom("CI", "90", NOW)).toEqual({
      name: "CI",
      expiresAt: "2027-03-24T12:00:00.000Z",
    });
  });

  it("leaves it open for a key that never expires", () => {
    expect(apiKeyRequestFrom("CI", "never", NOW)).toEqual({
      name: "CI",
      expiresAt: null,
    });
  });

  it("needs a name and one of the choices", () => {
    expect(apiKeyRequestFrom("", "90", NOW)).toHaveProperty("error");
    expect(apiKeyRequestFrom("x".repeat(201), "90", NOW)).toHaveProperty(
      "error",
    );
    expect(apiKeyRequestFrom("CI", "7", NOW)).toHaveProperty("error");
  });
});

describe("keys", () => {
  it("is expired from its expiry on", () => {
    expect(isExpired({ expiresAt: null }, NOW)).toBe(false);
    expect(isExpired({ expiresAt: NOW.toISOString() }, NOW)).toBe(true);
    expect(isExpired({ expiresAt: "2026-12-25T00:00:00.000Z" }, NOW)).toBe(
      false,
    );
  });

  it("lists the working keys first, newest first", () => {
    const keys = [
      key("old", "2026-01-01T00:00:00.000Z", null),
      key("expired", "2026-12-01T00:00:00.000Z", "2026-12-02T00:00:00.000Z"),
      key("new", "2026-12-20T00:00:00.000Z", "2027-12-20T00:00:00.000Z"),
    ];
    expect(sortedKeys(keys, NOW).map((k) => k.id)).toEqual([
      "new",
      "old",
      "expired",
    ]);
  });
});
