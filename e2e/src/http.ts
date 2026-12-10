/** A service's refusal: its status and RFC 9457 problem details. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string | undefined;
  readonly body: unknown;

  constructor(what: string, status: number, body: unknown) {
    const problem = (body ?? {}) as {
      code?: string;
      detail?: string;
      title?: string;
      errors?: unknown;
    };
    const errors = problem.errors ? ` ${JSON.stringify(problem.errors)}` : '';
    super(
      `${what}: ${status} ${problem.code ?? ''} ${problem.detail ?? problem.title ?? (typeof body === 'string' ? body : '')}${errors}`.trim(),
    );
    this.status = status;
    this.code = problem.code;
    this.body = body;
  }
}

export interface CallOptions {
  token?: string;
  body?: unknown;
  headers?: Record<string, string>;
}

/** One JSON call to a service, throwing `ApiError` on anything but 2xx. */
export async function call<T>(
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  url: string,
  options: CallOptions = {},
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: {
        accept: 'application/json',
        ...(options.body === undefined
          ? {}
          : { 'content-type': 'application/json' }),
        ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
        ...options.headers,
      },
      ...(options.body === undefined
        ? {}
        : { body: JSON.stringify(options.body) }),
      signal: AbortSignal.timeout(30_000),
    });
  } catch (error) {
    const cause = (error as { cause?: { code?: string } }).cause?.code;
    throw new Error(
      `${method} ${url}: no answer${cause ? ` (${cause})` : ''}. Is the service running?`,
      { cause: error },
    );
  }
  const text = await res.text();
  let body: unknown = text;
  try {
    body = text ? JSON.parse(text) : undefined;
  } catch {
    // Not JSON: keep the text for the error.
  }
  if (!res.ok) {
    throw new ApiError(`${method} ${new URL(url).pathname}`, res.status, body);
  }
  return body as T;
}

/** Waits for `attempt` to return something, trying again every `everyMs`. */
export async function eventually<T>(
  what: string,
  attempt: () => Promise<T | undefined>,
  { timeoutMs, everyMs = 1000 }: { timeoutMs: number; everyMs?: number },
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let last: unknown;
  for (;;) {
    try {
      const value = await attempt();
      if (value !== undefined) {
        return value;
      }
    } catch (error) {
      last = error;
    }
    if (Date.now() >= deadline) {
      const reason = last instanceof Error ? `: ${last.message}` : '';
      throw new Error(`Gave up waiting for ${what}${reason}`, { cause: last });
    }
    await new Promise((resolve) => setTimeout(resolve, everyMs));
  }
}
