import { Logger, ServiceUnavailableException } from '@nestjs/common';

import { fetchFailure, ProblemException } from '@initium/core';

export type UpstreamService =
  | 'Polis'
  | 'Pylon'
  | 'Kairos'
  | 'Archeion'
  | 'Agora'
  | 'Hephaestus'
  | 'Proxenos'
  | 'Ergon'
  | 'Themis'
  | 'Episteme'
  | 'Pistis';

/** What the generated clients return for a request. */
export interface UpstreamResult<T> {
  data?: T;
  error?: unknown;
  response?: Response;
}

/**
 * The body of a 2xx answer from Polis or Pylon, called with the person's
 * own token. Their refusals come back as problems with their status and
 * `code` (a refused token as `403`: Initium accepted it, so the owner of the
 * resource refused it); a 5xx, a timeout or no answer is a `503`. Never
 * retried: these calls create things, and a retry is the client's (the
 * onboarding resumes where it stopped).
 */
export async function upstreamCall<T>(
  service: UpstreamService,
  request: () => Promise<UpstreamResult<T>>,
  logger: Logger,
): Promise<T> {
  let result: UpstreamResult<T>;
  try {
    result = await request();
  } catch (error) {
    throw unavailable(service, fetchFailure(error), logger);
  }
  const { data, error, response } = result;
  if (!response) {
    throw unavailable(service, fetchFailure(error), logger);
  }
  if (response.ok && data !== undefined) {
    return data;
  }
  if (response.status >= 500 || response.ok) {
    throw unavailable(service, `HTTP ${response.status}`, logger);
  }

  const problem = (error ?? {}) as { code?: unknown; detail?: unknown };
  const status = response.status === 401 ? 403 : response.status;
  const code =
    typeof problem.code === 'string'
      ? problem.code
      : status === 403
        ? 'FORBIDDEN'
        : `HTTP_${status}`;
  const detail =
    typeof problem.detail === 'string'
      ? problem.detail
      : `It answered ${response.status}.`;
  throw new ProblemException(status, code, `${service}: ${detail}`, {
    upstream: service.toLowerCase(),
  });
}

/** A problem from Polis or Pylon with this code (e.g. `DEPARTMENT_SLUG_TAKEN`). */
export function isUpstreamProblem(error: unknown, code: string): boolean {
  return error instanceof ProblemException && error.code === code;
}

function unavailable(
  service: string,
  reason: string,
  logger: Logger,
): ServiceUnavailableException {
  logger.warn(`${service} didn't answer: ${reason}`);
  return new ServiceUnavailableException(
    `${service} can't be reached right now (${reason}). Send the request again to continue.`,
  );
}
