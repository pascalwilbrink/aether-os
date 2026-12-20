import {
  createZodDto,
  zGetRoutineCredentialPath,
  zReportRoutineRunPath,
  zRoutineCredentialResponse,
  zRoutineReport,
  zSetRoutineCredentialRequest,
} from '@hephaestus/core';

/** `:organizationId` and `:routineId`. */
export class RoutineCredentialParams extends createZodDto(
  zGetRoutineCredentialPath,
) {}
export class SetRoutineCredentialRequest extends createZodDto(
  zSetRoutineCredentialRequest,
) {}
export class RoutineCredentialResponse extends createZodDto(
  zRoutineCredentialResponse,
) {}

/** `:routineRunId`. */
export class RoutineRunParams extends createZodDto(zReportRoutineRunPath) {}
export class RoutineReport extends createZodDto(zRoutineReport) {}
