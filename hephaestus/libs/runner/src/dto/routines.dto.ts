import {
  createZodDto,
  zGetRoutineCredentialPath,
  zGetRoutineRunInputPath,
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
/** `:routineRunId` and `:fileId`. */
export class RoutineRunInputParams extends createZodDto(
  zGetRoutineRunInputPath,
) {}
export class RoutineReport extends createZodDto(zRoutineReport) {}
