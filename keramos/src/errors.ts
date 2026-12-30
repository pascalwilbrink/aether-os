/**
 * Errors a command ends with, each with its exit code (CLAUDE.md, Output and
 * exit codes). Anything else that escapes a command is a bug: exit code 1.
 */
export class KeramosError extends Error {
  constructor(
    message: string,
    readonly exitCode: number,
    /** What to do next, shown under the message. */
    readonly hint?: string,
  ) {
    super(message);
    this.name = new.target.name;
  }

  /** The service's problem details (RFC 9457) this error came from, written as is in JSON mode. */
  problem?: Record<string, unknown>;
}

/** The command failed: a service refused it, or answered 5xx. */
export class CommandFailedError extends KeramosError {
  constructor(message: string, hint?: string) {
    super(message, 1, hint);
  }
}

/** Wrong usage: an unknown flag or key, a missing or bad argument. */
export class UsageError extends KeramosError {
  constructor(message: string, hint?: string) {
    super(message, 2, hint);
  }
}

/** A command that's declared but not built yet (as Faber's). */
export class NotImplementedError extends KeramosError {
  constructor(command: string, step: string) {
    super(
      `\`keramos ${command}\` isn't implemented yet.`,
      2,
      `It comes with ${step} (keramos/CLAUDE.md, Roadmap).`,
    );
  }
}

/** Not signed in, or the token can't be refreshed. */
export class NotSignedInError extends KeramosError {
  constructor(
    message = 'Not signed in.',
    hint = 'Run `keramos account login`.',
  ) {
    super(message, 3, hint);
  }
}

export class NotFoundError extends KeramosError {
  constructor(message: string, hint?: string) {
    super(message, 4, hint);
  }
}

/** The role doesn't allow it. */
export class ForbiddenError extends KeramosError {
  constructor(message: string, hint?: string) {
    super(message, 5, hint);
  }
}
