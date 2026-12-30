import {
  createZodDto,
  zInvokeAgentPath,
  zInvokeCouncilPath,
} from '@hephaestus/core';

export class InvokeAgentParams extends createZodDto(zInvokeAgentPath) {}

export class InvokeCouncilParams extends createZodDto(zInvokeCouncilPath) {}
