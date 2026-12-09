import { HttpStatus } from '@nestjs/common';

import { ProblemException } from './problem.exception.js';
import { ProblemCode } from './problem.js';

/** What a rate limit answers (`RateLimitStore.take` and `peek`). */
export type RateLimitResult =
  | { allowed: true; remaining: number }
  | { allowed: false; retryAfterSeconds: number };

/** `429 RATE_LIMITED` with `Retry-After`, as problem details. */
export class RateLimitedException extends ProblemException {
  constructor(retryAfterSeconds: number, detail = 'Too many requests.') {
    super(
      HttpStatus.TOO_MANY_REQUESTS,
      ProblemCode.RATE_LIMITED,
      detail,
      {},
      { retryAfterSeconds },
    );
    this.name = 'RateLimitedException';
  }
}
