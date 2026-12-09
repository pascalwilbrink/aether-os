import { HttpStatus, ServiceUnavailableException } from '@nestjs/common';

import { DomainError, ProblemException } from '@kriterion/core';

/** Pylon, or the provider through it, refused the judge's model call. */
export class JudgeModelRefusedError extends DomainError {
  constructor(reason: string) {
    super(
      `The judge's model call was refused (${reason}): the evaluator version's model needs fixing.`,
      'JUDGE_MODEL_REFUSED',
    );
  }
}

/** The judge didn't answer with a score and reasoning (502; asking again may work). */
export class JudgeOutputInvalidError extends ProblemException {
  constructor() {
    super(
      HttpStatus.BAD_GATEWAY,
      'JUDGE_OUTPUT_INVALID',
      "The judge's model didn't answer with a score and reasoning.",
    );
  }
}

/** Pylon or the provider didn't answer (503; retried by the caller). */
export class JudgeUnavailableError extends ServiceUnavailableException {
  constructor(reason: string) {
    super(`Kriterion: the judge's model didn't answer (${reason}). Try again.`);
  }
}

/** What went wrong with a model call, as the AI SDK reports it. */
export type JudgeFailure =
  { kind: 'output' } | { kind: 'problem'; error: Error };

const OUTPUT_ERRORS = new Set([
  'AI_NoObjectGeneratedError',
  'AI_NoOutputGeneratedError',
  'AI_TypeValidationError',
  'AI_JSONParseError',
]);

interface ApiCallErrorLike {
  name: string;
  statusCode?: number;
  responseBody?: string;
  message: string;
}

/**
 * The AI SDK's error as Kriterion's answer (CLAUDE.md, Pylon's answers):
 * `402` and `403 MODEL_NOT_ALLOWED` passed on as Pylon gave them, any other
 * refusal `JUDGE_MODEL_REFUSED`, 429, 5xx and no answer `503`; an answer
 * that isn't a score and reasoning is `output` (asked again once).
 */
export function judgeFailureOf(error: unknown): JudgeFailure {
  const failure = findCause(error);
  if (!failure) {
    return {
      kind: 'problem',
      error: new JudgeUnavailableError(describe(error)),
    };
  }
  if (OUTPUT_ERRORS.has(failure.name)) {
    return { kind: 'output' };
  }
  const status = failure.statusCode;
  if (failure.name !== 'AI_APICallError' || status === undefined) {
    return {
      kind: 'problem',
      error: new JudgeUnavailableError(describe(failure)),
    };
  }
  const problem = parseProblem(failure.responseBody);
  if (status === 402 && problem?.code === 'BUDGET_EXHAUSTED') {
    return {
      kind: 'problem',
      error: new ProblemException(
        HttpStatus.PAYMENT_REQUIRED,
        'BUDGET_EXHAUSTED',
        problem.detail ?? 'A budget the task counts against has no room.',
        { budget: problem.budget },
      ),
    };
  }
  if (status === 403 && problem?.code === 'MODEL_NOT_ALLOWED') {
    return {
      kind: 'problem',
      error: new ProblemException(
        HttpStatus.FORBIDDEN,
        'MODEL_NOT_ALLOWED',
        problem.detail ?? "Policy doesn't allow the judge's model.",
        problem.policyId === undefined ? {} : { policyId: problem.policyId },
      ),
    };
  }
  if (status === 429 || status >= 500) {
    return {
      kind: 'problem',
      error: new JudgeUnavailableError(`HTTP ${status}`),
    };
  }
  return {
    kind: 'problem',
    error: new JudgeModelRefusedError(
      problem?.code ? `HTTP ${status}, ${problem.code}` : `HTTP ${status}`,
    ),
  };
}

/** The AI SDK wraps errors (retries, structured output): the one that says why. */
function findCause(error: unknown): ApiCallErrorLike | null {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current instanceof Error; depth++) {
    const named = current as ApiCallErrorLike & {
      lastError?: unknown;
      cause?: unknown;
    };
    if (named.name === 'AI_APICallError' || OUTPUT_ERRORS.has(named.name)) {
      return named;
    }
    current = named.lastError ?? named.cause;
  }
  return null;
}

interface PylonProblem {
  code?: string;
  detail?: string;
  budget?: unknown;
  policyId?: unknown;
}

function parseProblem(body: string | undefined): PylonProblem | null {
  if (!body) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(body);
    return typeof parsed === 'object' && parsed !== null
      ? (parsed as PylonProblem)
      : null;
  } catch {
    return null;
  }
}

function describe(error: unknown): string {
  if (error instanceof Error) {
    return error.name === 'TimeoutError' || error.name === 'AbortError'
      ? 'timed out'
      : error.message.slice(0, 200);
  }
  return 'no answer';
}
