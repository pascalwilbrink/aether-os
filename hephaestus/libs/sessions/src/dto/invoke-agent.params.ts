import { createZodDto, zInvokeAgentPath } from '@hephaestus/core';

export class InvokeAgentParams extends createZodDto(zInvokeAgentPath) {}
