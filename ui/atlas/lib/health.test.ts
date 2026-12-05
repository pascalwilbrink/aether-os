import { describe, expect, it } from "vitest";

import { summarize } from "./health";

const up = (required: boolean) =>
  ({ status: "up", required, latencyMs: 1 }) as const;
const down = (required: boolean) =>
  ({ status: "down", required, latencyMs: 1, error: "unreachable" }) as const;

describe("health", () => {
  it("is down without Pistis, degraded without Polis", () => {
    expect(summarize({ pistis: up(true), polis: up(false) }).status).toBe("ok");
    expect(summarize({ pistis: up(true), polis: down(false) }).status).toBe(
      "degraded",
    );
    expect(summarize({ pistis: down(true), polis: up(false) }).status).toBe(
      "down",
    );
  });
});
