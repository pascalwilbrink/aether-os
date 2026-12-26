import {
  createZodDto,
  zCreateProvisioningPlanPath,
  zCreateProvisioningPlanRequest,
  zGetProvisioningPlanPath,
  zListProvisioningPlansQuery,
  zProvisioningPlanPage,
  zProvisioningPlanResponse,
} from '@archeion/core';

/** `:organizationId`. */
export class PlansParams extends createZodDto(zCreateProvisioningPlanPath) {}
/** `:organizationId`, `:planId`. */
export class PlanParams extends createZodDto(zGetProvisioningPlanPath) {}
export class ListPlansQuery extends createZodDto(zListProvisioningPlansQuery) {}
export class CreatePlanRequest extends createZodDto(
  zCreateProvisioningPlanRequest,
) {}
export class PlanResponse extends createZodDto(zProvisioningPlanResponse) {}
export class PlanPage extends createZodDto(zProvisioningPlanPage) {}
