import { DomainError } from '@kriterion/core';

export class SuiteArchivedError extends DomainError {
  constructor(suiteId: string) {
    super(`Suite ${suiteId} is archived.`, 'SUITE_ARCHIVED');
  }
}

/** A version's cases can't be evaluated, for every reason listed. */
export class SuiteVersionInvalidError extends DomainError {
  constructor(readonly problems: readonly string[]) {
    super(problems.join(' '), 'SUITE_VERSION_INVALID');
  }
}
