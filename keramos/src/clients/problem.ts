import {
  CommandFailedError,
  ForbiddenError,
  type KeramosError,
  NotFoundError,
  NotSignedInError,
} from '../errors.js';

/** What a generated client's call returns (`@hey-api/client-fetch`, not throwing). */
export interface CallResult<T> {
  data?: T;
  error?: unknown;
  response?: Response;
}

/**
 * A service's answer, or the error a command ends with: its problem details
 * (RFC 9457, `../docs/api.md`) mapped to an exit code (CLAUDE.md, Output and
 * exit codes), kept whole for JSON output.
 */
export async function answer<T>(
  service: string,
  url: string,
  call: () => Promise<CallResult<T>>,
): Promise<T> {
  let result: CallResult<T>;
  try {
    result = await call();
  } catch {
    throw unreachable(service, url);
  }
  const { data, error, response } = result;
  if (!response) throw unreachable(service, url);
  if (response.ok && data !== undefined) return data;
  throw fromProblem(service, response.status, error);
}

function unreachable(service: string, url: string): KeramosError {
  return new CommandFailedError(
    `${service} can't be reached at ${url}.`,
    `Is it running? \`keramos config list\` shows the URLs Keramos uses.`,
  );
}

const text = (value: unknown) =>
  typeof value === 'string' && value.trim() ? value : undefined;

export function fromProblem(
  service: string,
  status: number,
  body: unknown,
): KeramosError {
  const problem =
    body && typeof body === 'object' && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : undefined;
  const code = text(problem?.code);
  const message =
    text(problem?.detail) ??
    text(problem?.title) ??
    `${service} answered HTTP ${status}.`;
  const traceId = text(problem?.traceId);
  const trace = traceId ? `Trace ID ${traceId}.` : undefined;

  let error: KeramosError;
  if (status === 401 || code === 'ACCESS_CHANGED') {
    error = new NotSignedInError(
      code === 'ACCESS_CHANGED'
        ? 'Your access changed since you signed in.'
        : `${service} refused the token.`,
    );
  } else if (status === 403) {
    error = new ForbiddenError(message, trace);
  } else if (status === 404) {
    error = new NotFoundError(message, trace);
  } else {
    error = new CommandFailedError(message, trace);
  }
  if (problem) error.problem = problem;
  return error;
}
