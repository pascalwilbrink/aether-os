import { EvaluatorPins, InvalidTaskCriteriaError } from '@hephaestus/tasks';
import {
  Judges,
  type JudgeCheck,
  type JudgeRequest,
  type JudgeVerdict,
} from '@hephaestus/runner';

interface FakeEvaluator {
  status: 'active' | 'archived';
  publishedVersionId: string | null;
  /** Its versions and whether each may be pinned (published or deprecated). */
  versions: Map<string, boolean>;
}

/**
 * Kriterion's evaluators as each test sets them up (`add`), pinned as
 * `KriterionEvaluatorPins` would; `unavailable` makes it not answer.
 */
export class FakeEvaluatorPins extends EvaluatorPins {
  readonly evaluators = new Map<string, FakeEvaluator>();
  unavailable: Error | null = null;

  add(
    evaluatorId: string,
    publishedVersionId: string | null,
    options: Partial<Omit<FakeEvaluator, 'publishedVersionId'>> = {},
  ): void {
    const versions = options.versions ?? new Map<string, boolean>();
    if (publishedVersionId) versions.set(publishedVersionId, true);
    this.evaluators.set(evaluatorId, {
      status: options.status ?? 'active',
      publishedVersionId,
      versions,
    });
  }

  protected resolve(
    _organizationId: string,
    check: JudgeCheck,
  ): Promise<string> {
    if (this.unavailable) return Promise.reject(this.unavailable);
    const evaluator = this.evaluators.get(check.evaluatorId);
    if (!evaluator || evaluator.status !== 'active') {
      return Promise.reject(
        new InvalidTaskCriteriaError(
          `Evaluator ${check.evaluatorId} can't judge`,
        ),
      );
    }
    const versionId = check.evaluatorVersionId ?? evaluator.publishedVersionId;
    if (!versionId || !evaluator.versions.get(versionId)) {
      return Promise.reject(
        new InvalidTaskCriteriaError(
          `No usable version of ${check.evaluatorId}`,
        ),
      );
    }
    return Promise.resolve(versionId);
  }
}

/**
 * Kriterion's judges: every request recorded; each answers the next of
 * `verdicts` (the last one again), or throws `failure`.
 */
export class FakeJudges extends Judges {
  readonly requests: JudgeRequest[] = [];
  verdicts: Omit<JudgeVerdict, 'passed' | 'threshold'>[] = [
    { score: 0.9, reasoning: 'Clear and complete.' },
  ];
  failure: Error | null = null;

  judge(request: JudgeRequest): Promise<JudgeVerdict> {
    this.requests.push(request);
    if (this.failure) return Promise.reject(this.failure);
    const verdict =
      this.verdicts.length > 1 ? this.verdicts.shift()! : this.verdicts[0];
    const threshold = request.check.threshold ?? 0.7;
    return Promise.resolve({
      ...verdict,
      threshold,
      passed: verdict.score >= threshold,
    });
  }
}
