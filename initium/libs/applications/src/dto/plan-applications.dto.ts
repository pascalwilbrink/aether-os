import {
  createZodDto,
  zApplyPlanPath,
  zApplyPlanRequest,
  zGetPlanApplicationPath,
  zListPlanApplicationsQuery,
  zPlanApplicationPage,
  zPlanApplicationResponse,
} from '@initium/core';

/** `:organizationId`. */
export class ApplicationsParams extends createZodDto(zApplyPlanPath) {}
/** `:organizationId`, `:applicationId`. */
export class ApplicationParams extends createZodDto(zGetPlanApplicationPath) {}
export class ListApplicationsQuery extends createZodDto(
  zListPlanApplicationsQuery,
) {}
export class ApplyPlanRequest extends createZodDto(zApplyPlanRequest) {}
export class PlanApplicationResponse extends createZodDto(
  zPlanApplicationResponse,
) {}
export class PlanApplicationPage extends createZodDto(zPlanApplicationPage) {}
