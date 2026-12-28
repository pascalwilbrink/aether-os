import { describe, expect, it } from "vitest";

import { REQUIRE_MFA_CHOICES, requireMfaChoice } from "./security-settings";

describe("requireMfa choices", () => {
  it("offers every value once, nobody first", () => {
    expect(REQUIRE_MFA_CHOICES.map((choice) => choice.value)).toEqual([
      "none",
      "admins",
      "everyone",
    ]);
  });

  it("names the current one, unknown as nobody", () => {
    expect(requireMfaChoice("admins").label).toBe("Owners and admins");
    expect(requireMfaChoice(undefined).value).toBe("none");
  });
});
