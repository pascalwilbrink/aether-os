import {
  ValidationProblemException,
  FieldErrorCode,
  type ProblemFieldError,
} from '@themis/core';

import type { PolicySetVersionRequest } from './dto/policy-set-version.request.js';

/** The most a version's params may be, as JSON. */
export const MAX_PARAMS_BYTES = 256 * 1024;

/**
 * What the spec's schema can't say about a version's content: module paths
 * are unique, at least one module isn't a test, and the params fit (400).
 */
export function assertVersionContent(dto: PolicySetVersionRequest): void {
  const errors: ProblemFieldError[] = [];
  const seen = new Set<string>();
  dto.modules.forEach((module, index) => {
    if (seen.has(module.path)) {
      errors.push(
        field(`/modules/${index}/path`, `${module.path} is there twice.`),
      );
    }
    seen.add(module.path);
  });
  if (dto.modules.every((module) => module.path.endsWith('_test.rego'))) {
    errors.push(
      field(
        '/modules',
        "A version needs at least one module that isn't a test.",
      ),
    );
  }
  if (Buffer.byteLength(JSON.stringify(dto.params)) > MAX_PARAMS_BYTES) {
    errors.push(
      field(
        '/params',
        `Params are at most ${MAX_PARAMS_BYTES / 1024} KiB as JSON.`,
      ),
    );
  }
  if (errors.length > 0) {
    throw new ValidationProblemException(errors);
  }
}

function field(pointer: string, detail: string): ProblemFieldError {
  return { pointer, parameter: null, code: FieldErrorCode.INVALID, detail };
}
