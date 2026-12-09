import { createZodDto, zSuiteVersionPage } from '@kriterion/core';

/** Highest version first. */
export class SuiteVersionPage extends createZodDto(zSuiteVersionPage) {}
