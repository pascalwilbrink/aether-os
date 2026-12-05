/** One service Atlas calls, as Atlas's `/health` reports it. */
export interface DependencyCheck {
  status: "up" | "down";
  required: boolean;
  latencyMs: number;
  error?: string;
}

export interface AtlasHealth {
  status: "ok" | "degraded" | "down";
  service: "atlas";
  checks: Record<string, DependencyCheck>;
}

/** How long Atlas waits for a service's `/health/live`. */
export const HEALTH_TIMEOUT_MS = 2000;

/**
 * Atlas's health, in the services' format (`docs/engineering.md`, Health
 * checks): `down` without Pistis, since nobody can sign in then;
 * `degraded` when Polis is down, as its pages fail.
 */
export function summarize(
  checks: Record<string, DependencyCheck>,
): AtlasHealth {
  const failed = Object.values(checks).filter(
    (check) => check.status === "down",
  );
  return {
    status: failed.some((check) => check.required)
      ? "down"
      : failed.length > 0
        ? "degraded"
        : "ok",
    service: "atlas",
    checks,
  };
}

/** Whether a service runs: its `/health/live`, within the timeout. */
export async function probe(
  url: string,
  required: boolean,
): Promise<DependencyCheck> {
  const started = performance.now();
  const latency = () => Math.round(performance.now() - started);
  try {
    const response = await fetch(new URL("/health/live", url), {
      cache: "no-store",
      signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS),
    });
    await response.body?.cancel();
    return response.ok
      ? { status: "up", required, latencyMs: latency() }
      : {
          status: "down",
          required,
          latencyMs: latency(),
          error: `answered HTTP ${response.status}`,
        };
  } catch (error) {
    return {
      status: "down",
      required,
      latencyMs: latency(),
      error:
        error instanceof Error && error.name === "TimeoutError"
          ? `no answer in ${HEALTH_TIMEOUT_MS} ms`
          : "unreachable",
    };
  }
}
