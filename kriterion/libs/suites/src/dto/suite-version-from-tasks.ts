import {
  createZodDto,
  zSuiteVersionFromTasksRequest,
  zSuiteVersionFromTasksResponse,
} from '@kriterion/core';

export class SuiteVersionFromTasksRequest extends createZodDto(
  zSuiteVersionFromTasksRequest,
) {}
export class SuiteVersionFromTasksResponse extends createZodDto(
  zSuiteVersionFromTasksResponse,
) {}
