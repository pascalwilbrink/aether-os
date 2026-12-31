/**
 * Each service's `/health` (Krepis's `HealthModule`, `../docs/engineering.md`,
 * Health checks): public, no token, unversioned, so not in the contracts.
 * Keramos never imports Krepis, so the report's shape is mirrored here.
 */
export interface HealthCheckResult {
  status: 'up' | 'down';
  required: boolean;
  latencyMs: number;
  error?: string;
}

/** `GET /health`'s body: `200` when `ok` or `degraded`, `503` when `down`. */
export interface HealthReport {
  status: 'ok' | 'degraded' | 'down';
  service: string;
  shuttingDown?: true;
  checks: Record<string, HealthCheckResult>;
}

/**
 * What Keramos makes of one service: its own report, or why there's none
 * (`unreachable`: no answer in time; `unknown`: an answer that isn't a
 * health report, such as a wrong URL's 404).
 */
export type ServiceHealth =
  | {
      status: HealthReport['status'];
      latencyMs: number;
      report: HealthReport;
    }
  | {
      status: 'unreachable' | 'unknown';
      latencyMs: number;
      error: string;
    };

const isReport = (body: unknown): body is HealthReport =>
  typeof body === 'object' &&
  body !== null &&
  ['ok', 'degraded', 'down'].includes((body as HealthReport).status) &&
  typeof (body as HealthReport).checks === 'object';

/** Why a fetch failed, as people read it: the system's code, else its message. */
function reason(error: unknown, timeoutMs: number): string {
  if (error instanceof DOMException && error.name === 'TimeoutError')
    return `no answer within ${timeoutMs / 1000} s`;
  const cause = (error as { cause?: { code?: string; message?: string } })
    .cause;
  return cause?.code ?? cause?.message ?? (error as Error).message;
}

/** Asks one service for its health; never throws. */
export async function checkHealth(
  url: string,
  timeoutMs: number,
): Promise<ServiceHealth> {
  const started = performance.now();
  const latency = () => Math.round(performance.now() - started);
  let response: Response;
  try {
    response = await fetch(`${url}/health`, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    return {
      status: 'unreachable',
      latencyMs: latency(),
      error: reason(error, timeoutMs),
    };
  }
  const body: unknown = await response.json().catch(() => undefined);
  if ((response.status === 200 || response.status === 503) && isReport(body))
    return { status: body.status, latencyMs: latency(), report: body };
  return {
    status: 'unknown',
    latencyMs: latency(),
    error: `answered ${response.status} without a health report`,
  };
}

/** The checks a report says are down, required ones first: what to look at. */
export function downChecks(
  report: HealthReport,
): { name: string; required: boolean; error?: string }[] {
  return Object.entries(report.checks)
    .filter(([, check]) => check.status === 'down')
    .map(([name, check]) => ({
      name,
      required: check.required,
      error: check.error,
    }))
    .sort((a, b) => Number(b.required) - Number(a.required));
}
