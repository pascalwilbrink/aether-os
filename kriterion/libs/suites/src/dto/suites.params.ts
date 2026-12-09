import { createZodDto, zListSuitesPath } from '@kriterion/core';

/** `:organizationId` (a UUID). */
export class SuitesParams extends createZodDto(zListSuitesPath) {}
