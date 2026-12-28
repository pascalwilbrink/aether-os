import {
  createZodDto,
  zEvaluationComparisonDetail,
  zEvaluationComparisonPage,
  zEvaluationComparisonRequest,
  zEvaluationComparisonResponse,
  zGetEvaluationComparisonPath,
  zListEvaluationComparisonsPath,
  zListEvaluationComparisonsQuery,
} from '@kriterion/core';

export class EvaluationComparisonRequest extends createZodDto(
  zEvaluationComparisonRequest,
) {}

export class EvaluationComparisonResponse extends createZodDto(
  zEvaluationComparisonResponse,
) {}

export class EvaluationComparisonDetail extends createZodDto(
  zEvaluationComparisonDetail,
) {}

/** Newest first. */
export class EvaluationComparisonPage extends createZodDto(
  zEvaluationComparisonPage,
) {}

/** `:organizationId` and `:projectId` (UUIDs). */
export class EvaluationComparisonsParams extends createZodDto(
  zListEvaluationComparisonsPath,
) {}

/** `:organizationId`, `:projectId` and `:comparisonId` (UUIDs). */
export class EvaluationComparisonParams extends createZodDto(
  zGetEvaluationComparisonPath,
) {}

/** `?limit=&cursor=&suiteId=&agentId=`. */
export class ListEvaluationComparisonsQuery extends createZodDto(
  zListEvaluationComparisonsQuery,
) {}
