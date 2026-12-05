import { createZodDto, zPolicySetVersionPage } from '@themis/core';

/** Highest version first. */
export class PolicySetVersionPage extends createZodDto(zPolicySetVersionPage) {}
