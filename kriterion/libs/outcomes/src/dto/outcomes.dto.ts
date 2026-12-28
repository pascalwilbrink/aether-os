import {
  createZodDto,
  zAgentOutcomePage,
  zCompareAgentVersionsPath,
  zCompareAgentVersionsQuery,
  zListAgentOutcomesPath,
  zListAgentOutcomesQuery,
  zOutcomeSummaryResponse,
  zSummarizeAgentOutcomesPath,
  zSummarizeAgentOutcomesQuery,
  zVersionComparisonResponse,
} from '@kriterion/core';

export class SummarizeOutcomesParams extends createZodDto(
  zSummarizeAgentOutcomesPath,
) {}
export class SummarizeOutcomesQuery extends createZodDto(
  zSummarizeAgentOutcomesQuery,
) {}
export class OutcomeSummaryResponse extends createZodDto(
  zOutcomeSummaryResponse,
) {}
export class CompareVersionsParams extends createZodDto(
  zCompareAgentVersionsPath,
) {}
export class CompareVersionsQuery extends createZodDto(
  zCompareAgentVersionsQuery,
) {}
export class VersionComparisonResponse extends createZodDto(
  zVersionComparisonResponse,
) {}
export class ListOutcomesParams extends createZodDto(zListAgentOutcomesPath) {}
export class ListOutcomesQuery extends createZodDto(zListAgentOutcomesQuery) {}
export class AgentOutcomePage extends createZodDto(zAgentOutcomePage) {}
