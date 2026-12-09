import { createZodDto, zGetSuiteVersionPath } from '@kriterion/core';

/** `:organizationId`, `:suiteId` (UUIDs) and `:version` (a number). */
export class SuiteVersionParams extends createZodDto(zGetSuiteVersionPath) {}
