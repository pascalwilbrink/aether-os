import { createZodDto, zCreatePlannedTaskRequest } from '@hephaestus/core';

export class CreatePlannedTaskRequest extends createZodDto(
  zCreatePlannedTaskRequest,
) {}
