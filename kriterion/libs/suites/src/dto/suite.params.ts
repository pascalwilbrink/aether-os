import { createZodDto, zGetSuitePath } from '@kriterion/core';

/** `:organizationId` and `:suiteId` (UUIDs). */
export class SuiteParams extends createZodDto(zGetSuitePath) {}
