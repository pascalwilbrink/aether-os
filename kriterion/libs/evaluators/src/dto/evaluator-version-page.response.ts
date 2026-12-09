import { createZodDto, zEvaluatorVersionPage } from '@kriterion/core';

/** Highest version first. */
export class EvaluatorVersionPage extends createZodDto(zEvaluatorVersionPage) {}
