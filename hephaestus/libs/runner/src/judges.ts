import {
  createKriterionHttpClient,
  fetchFailure,
  KriterionApi,
  type ApiTypes,
} from '@hephaestus/core';
import { BudgetExceededError, type BudgetScope } from '@hephaestus/models';

import { RunnerFailure } from './runner.errors.js';

export type JudgeCheck = Extract<ApiTypes.CriterionCheck, { type: 'judge' }>;

/** A text or JSON artifact's content given to a judge; longer is cut. */
export const MAX_SUBJECT_CHARS = 64 * 1024;
/** Kriterion's limits: 20 subjects, 512 KiB of content together. */
const MAX_SUBJECTS = 20;
const MAX_SUBJECTS_BYTES = 512 * 1024;

export interface JudgeSubject {
  artifactId: string;
  kind: string;
  title: string;
  content: string;
}

export interface JudgeRequest {
  /** The task's own token: the judge's model call is the task's. */
  token: string;
  organizationId: string;
  projectId: string;
  executionId: string;
  round: number;
  criterion: { key: string; description: string };
  check: JudgeCheck;
  subjects: JudgeSubject[];
  signal?: AbortSignal;
}

export interface JudgeVerdict {
  score: number;
  threshold: number;
  passed: boolean;
  reasoning: string;
}

/**
 * Kriterion's judges (kriterion/CLAUDE.md) for `judge` checks. A judge
 * that can't answer is never a pass: failures are `RunnerFailure`s
 * (retryable when retrying may help), and a budget that ran out is a
 * `BudgetExceededError` (the task pauses).
 */
export abstract class Judges {
  abstract judge(request: JudgeRequest): Promise<JudgeVerdict>;
}

/** No `KRITERION_URL`: a task with `judge` criteria can't be created, so never asked. */
export class NoJudges extends Judges {
  judge(): Promise<JudgeVerdict> {
    return Promise.reject(
      new RunnerFailure(
        'A judge check needs Kriterion, and Hephaestus has none configured (KRITERION_URL)',
        'infrastructure',
        false,
      ),
    );
  }
}

export class KriterionJudges extends Judges {
  constructor(
    private readonly baseUrl: string,
    /** A judgement: the model call, and Kriterion asking once more. */
    private readonly timeoutMs = 300_000,
  ) {
    super();
  }

  async judge(request: JudgeRequest): Promise<JudgeVerdict> {
    const signals = [AbortSignal.timeout(this.timeoutMs)];
    if (request.signal) signals.push(request.signal);
    const client = createKriterionHttpClient({
      baseUrl: this.baseUrl,
      fetch: (input, init) =>
        fetch(input, { ...init, signal: AbortSignal.any(signals) }),
      auth: () => request.token,
    });
    let result: Awaited<ReturnType<typeof KriterionApi.createJudgement>>;
    try {
      result = await KriterionApi.createJudgement({
        client,
        path: {
          organizationId: request.organizationId,
          projectId: request.projectId,
        },
        headers: {
          'Idempotency-Key': `${request.executionId}:${request.round}:${request.criterion.key}`,
        },
        body: {
          evaluatorVersionId: request.check.evaluatorVersionId!,
          executionId: request.executionId,
          round: request.round,
          criterion: request.criterion,
          ...(request.check.threshold !== undefined && {
            threshold: request.check.threshold,
          }),
          subjects: request.subjects,
        },
      });
    } catch (error) {
      throw unavailable(fetchFailure(error));
    }
    const { data, response } = result;
    if (!response) {
      throw unavailable(fetchFailure(result.error));
    }
    if (data && (response.status === 200 || response.status === 201)) {
      return {
        score: data.score,
        threshold: data.threshold,
        passed: data.passed,
        reasoning: data.reasoning,
      };
    }
    throw failureOf(response.status, result.error);
  }
}

const BUDGET_SCOPES: readonly BudgetScope[] = [
  'organization',
  'project',
  'agent',
  'task_tree',
];

/** Kriterion's answer (kriterion/CLAUDE.md, Failing closed) as the runner's. */
export function failureOf(status: number, body: unknown): Error {
  const problem = (body ?? {}) as {
    code?: unknown;
    detail?: unknown;
    budget?: { scope?: unknown; scopeId?: unknown };
  };
  const detail =
    typeof problem.detail === 'string' ? problem.detail : `HTTP ${status}`;
  if (status === 402 && problem.code === 'BUDGET_EXHAUSTED') {
    const scope = problem.budget?.scope;
    if (BUDGET_SCOPES.includes(scope as BudgetScope)) {
      const scopeId = problem.budget?.scopeId;
      return new BudgetExceededError(
        scope as BudgetScope,
        typeof scopeId === 'string' ? scopeId : null,
      );
    }
  }
  if (status === 403 && problem.code === 'MODEL_NOT_ALLOWED') {
    return new RunnerFailure(
      `Policy doesn't allow the judge's model: ${detail}`,
      'policy_denied',
    );
  }
  if (status === 429 || status === 401 || status >= 500) {
    // Kriterion, Pylon or the provider not answering (502: the judge's
    // answer wasn't a verdict, twice); a stale token: the next try gets a
    // new one.
    return unavailable(detail);
  }
  // 400, 403, 404, 409 (the evaluator version or its model): retrying won't fix it.
  return new RunnerFailure(
    `Kriterion refused the judgement: ${detail}`,
    'infrastructure',
    false,
  );
}

const unavailable = (reason: string) =>
  new RunnerFailure(
    `Kriterion couldn't judge: ${reason}`,
    'infrastructure',
    true,
  );

/**
 * What a judge sees of the run's artifacts (kriterion/CLAUDE.md, Known
 * limits): text and JSON content (each cut at `MAX_SUBJECT_CHARS`), a pull
 * request's title, description and branch, a file's name and type. Never
 * verification records, partial or rejected artifacts.
 */
export function subjectsOf(
  artifacts: readonly ApiTypes.ArtifactResponse[],
): JudgeSubject[] {
  // The newest first, while they fit; given oldest first.
  const subjects: JudgeSubject[] = [];
  let bytes = 0;
  for (const artifact of [...artifacts].reverse()) {
    if (subjects.length === MAX_SUBJECTS) break;
    if (artifact.status === 'partial' || artifact.status === 'rejected') {
      continue;
    }
    const whole = contentOf(artifact);
    if (whole === null) continue;
    const content = cut(whole);
    bytes += Buffer.byteLength(content);
    if (bytes > MAX_SUBJECTS_BYTES) break;
    subjects.push({
      artifactId: artifact.id,
      kind: artifact.kind,
      title: artifact.title,
      content,
    });
  }
  return subjects.reverse();
}

const CUT_NOTE = '\n[… cut here]';

function cut(content: string): string {
  return content.length > MAX_SUBJECT_CHARS
    ? `${content.slice(0, MAX_SUBJECT_CHARS - CUT_NOTE.length)}${CUT_NOTE}`
    : content;
}

function contentOf(artifact: ApiTypes.ArtifactResponse): string | null {
  switch (artifact.kind) {
    case 'text':
      return artifact.content;
    case 'json':
      return JSON.stringify(artifact.content, null, 2);
    case 'pull_request':
      return `Pull request from ${artifact.branch} into ${artifact.baseBranch} of ${artifact.repository}.\n\n${artifact.description}`;
    case 'file':
      return `A file: ${artifact.fileName} (${artifact.contentType}, ${artifact.sizeBytes} bytes). Its content isn't shown.`;
    case 'task_plan':
      return JSON.stringify(
        {
          summary: artifact.summary,
          entries: artifact.entries,
          outcomeEntryKey: artifact.outcomeEntryKey,
        },
        null,
        2,
      );
    default:
      return null;
  }
}
