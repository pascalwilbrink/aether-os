import { describe, expect, it } from "vitest";

import {
  canRequestExport,
  exportSummary,
  sizeOf,
} from "./organization-exports";

const part = (service: string, status: "pending" | "completed" | "failed") => ({
  service,
  status,
  reason: null,
});

describe("exportSummary", () => {
  it("counts the parts written while it runs", () => {
    expect(
      exportSummary({
        status: "requested",
        failureReason: null,
        parts: [part("agora", "completed"), part("polis", "pending")],
      }),
    ).toBe("Being written: 1 of 2 services have written their part.");
  });

  it("says why it failed, and which services", () => {
    expect(
      exportSummary({
        status: "failed",
        failureReason: "timed-out",
        parts: [part("seshat", "failed"), part("polis", "completed")],
      }),
    ).toBe(
      "Failed: a service didn't answer in time (seshat). Nothing of it was kept.",
    );
  });

  it("names the other states", () => {
    expect(
      exportSummary({ status: "ready", failureReason: null, parts: [] }),
    ).toBe("Ready");
  });
});

describe("canRequestExport", () => {
  it("waits while one is being written", () => {
    expect(
      canRequestExport([{ status: "ready" }, { status: "requested" }]),
    ).toBe(false);
    expect(canRequestExport([{ status: "failed" }])).toBe(true);
  });
});

describe("sizeOf", () => {
  it("writes sizes in words", () => {
    expect(sizeOf(1)).toBe("1 byte");
    expect(sizeOf(999)).toBe("999 bytes");
    expect(sizeOf(2_500_000)).toBe("2.5 MB");
    expect(sizeOf(3_200_000_000)).toBe("3.2 GB");
  });
});
