import { createZodDto, zCreatePlannedTaskPath } from '@hephaestus/core';

export class PlannedTaskParams extends createZodDto(zCreatePlannedTaskPath) {}
