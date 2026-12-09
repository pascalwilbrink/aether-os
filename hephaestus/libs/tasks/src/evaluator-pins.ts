import { ServiceUnavailableException } from '@nestjs/common';

import {
  createKriterionHttpClient,
  fetchFailure,
  KriterionApi,
  type ApiTypes,
  type ServiceTokens,
} from '@hephaestus/core';

import { InvalidTaskCriteriaError } from './task.errors.js';

type Criterion = ApiTypes.AcceptanceCriterionRequest;
type JudgeCheck = Extract<ApiTypes.CriterionCheck, { type: 'judge' }>;

/**
 * Pins the evaluator version of every `judge` criterion of a new task
 * (kriterion/CLAUDE.md, Pins in Hephaestus): the version the check names
 * (it must be the evaluator's, published or deprecated) or the evaluator's
 * published one, so every execution and retry is judged by the same
 * version. The evaluator must be the organization's and active
 * (`TASK_CRITERIA_INVALID`). Other criteria are returned as they are.
 */
export abstract class EvaluatorPins {
  async pin(
    organizationId: string,
    criteria: readonly Criterion[] | undefined,
  ): Promise<Criterion[]> {
    const pinned: Criterion[] = [];
    const versions = new Map<string, Promise<string>>();
    for (const criterion of criteria ?? []) {
      const { check } = criterion;
      if (check.type !== 'judge') {
        pinned.push(criterion);
        continue;
      }
      const key = `${check.evaluatorId}:${check.evaluatorVersionId ?? ''}`;
      let version = versions.get(key);
      if (!version) {
        version = this.resolve(organizationId, check);
        versions.set(key, version);
      }
      pinned.push({
        ...criterion,
        check: { ...check, evaluatorVersionId: await version },
      });
    }
    return pinned;
  }

  /** The version a `judge` check pins. */
  protected abstract resolve(
    organizationId: string,
    check: JudgeCheck,
  ): Promise<string>;
}

/** No `KRITERION_URL`: a task can't have `judge` criteria. */
export class NoEvaluatorPins extends EvaluatorPins {
  protected resolve(): Promise<string> {
    return Promise.reject(
      new InvalidTaskCriteriaError(
        "Judge checks aren't available here: Hephaestus has no Kriterion configured.",
      ),
    );
  }
}

/** Kriterion's evaluators, read with Hephaestus's own token (`platform:read`). */
export class KriterionEvaluatorPins extends EvaluatorPins {
  constructor(
    private readonly baseUrl: string,
    private readonly serviceTokens: ServiceTokens,
    private readonly timeoutMs = 5_000,
  ) {
    super();
  }

  protected async resolve(
    organizationId: string,
    check: JudgeCheck,
  ): Promise<string> {
    const evaluator = await this.read(
      (client) =>
        KriterionApi.getEvaluator({
          client,
          path: { organizationId, evaluatorId: check.evaluatorId },
        }),
      `Evaluator ${check.evaluatorId} isn't the organization's.`,
    );
    if (evaluator.status !== 'active') {
      throw new InvalidTaskCriteriaError(
        `Evaluator ${evaluator.name} is archived: new tasks can't be judged by it.`,
      );
    }
    if (!check.evaluatorVersionId) {
      if (!evaluator.publishedVersionId) {
        throw new InvalidTaskCriteriaError(
          `Evaluator ${evaluator.name} has no published version.`,
        );
      }
      return evaluator.publishedVersionId;
    }
    const notIts = `Evaluator version ${check.evaluatorVersionId} isn't one of evaluator ${evaluator.name}'s.`;
    const version = await this.read(
      (client) =>
        KriterionApi.getEvaluatorVersion({
          client,
          path: {
            organizationId,
            evaluatorId: check.evaluatorId,
            versionId: check.evaluatorVersionId!,
          },
        }),
      notIts,
    );
    if (version.evaluatorId !== evaluator.id) {
      throw new InvalidTaskCriteriaError(notIts);
    }
    if (version.status === 'draft') {
      throw new InvalidTaskCriteriaError(
        `Version ${version.version} of evaluator ${evaluator.name} is a draft: a task pins a published or deprecated version.`,
      );
    }
    return version.id;
  }

  /** One GET; a stale token of Hephaestus's own is renewed once. */
  private async read<T>(
    call: (
      client: ReturnType<typeof createKriterionHttpClient>,
    ) => Promise<{ data?: T; response?: Response }>,
    notFound: string,
    renewed = false,
  ): Promise<T> {
    let token: string;
    try {
      token = await this.serviceTokens.token();
    } catch (error) {
      throw unavailable(`no token from Pistis (${String(error)})`);
    }
    const client = createKriterionHttpClient({
      baseUrl: this.baseUrl,
      fetch: (input, init) =>
        fetch(input, { ...init, signal: AbortSignal.timeout(this.timeoutMs) }),
      auth: () => token,
    });
    let result: { data?: T; response?: Response; error?: unknown };
    try {
      result = await call(client);
    } catch (error) {
      throw unavailable(fetchFailure(error));
    }
    const status = result.response?.status ?? 0;
    if (result.data && status === 200) {
      return result.data;
    }
    if (status === 401 && !renewed) {
      this.serviceTokens.invalidate();
      return this.read(call, notFound, true);
    }
    if (status === 404) {
      throw new InvalidTaskCriteriaError(notFound);
    }
    throw unavailable(
      result.response ? `HTTP ${status}` : fetchFailure(result.error),
    );
  }
}

const unavailable = (reason: string) =>
  new ServiceUnavailableException(`Kriterion is unavailable: ${reason}`);
