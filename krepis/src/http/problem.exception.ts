/** What a `ProblemException` can carry besides its status, code and detail. */
export interface ProblemOptions {
  /**
   * Seconds the client should wait before trying again, sent as
   * `Retry-After` (`../docs/api.md`): with `429`, and with `503` when the
   * service knows better than the default.
   */
  retryAfterSeconds?: number;
}

/**
 * A problem a service states fully itself: its status, `code`, `detail`
 * (shown as is, even for a 5xx) and extension members (`../docs/api.md`),
 * e.g. Pylon's `402 BUDGET_EXHAUSTED` with the `budget` that ran out.
 * Extensions never replace the standard members.
 */
export class ProblemException extends Error {
  readonly retryAfterSeconds?: number;

  constructor(
    readonly status: number,
    readonly code: string,
    detail: string,
    readonly extensions: Record<string, unknown> = {},
    options: ProblemOptions = {},
  ) {
    super(detail);
    this.name = 'ProblemException';
    this.retryAfterSeconds = options.retryAfterSeconds;
  }
}
