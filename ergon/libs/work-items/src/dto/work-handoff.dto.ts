import {
  createZodDto,
  zGetWorkHandoffPath,
  zListWorkHandoffsQuery,
  zWorkHandoffPage,
  zWorkHandoffRequest,
  zWorkHandoffResolution,
  zWorkHandoffResponse,
} from '@ergon/core';

export class WorkHandoffRequest extends createZodDto(zWorkHandoffRequest) {}
export class WorkHandoffResolution extends createZodDto(
  zWorkHandoffResolution,
) {}
export class WorkHandoffResponse extends createZodDto(zWorkHandoffResponse) {}
export class WorkHandoffPage extends createZodDto(zWorkHandoffPage) {}
export class HandoffParams extends createZodDto(zGetWorkHandoffPath) {}
export class ListWorkHandoffsQuery extends createZodDto(
  zListWorkHandoffsQuery,
) {}
