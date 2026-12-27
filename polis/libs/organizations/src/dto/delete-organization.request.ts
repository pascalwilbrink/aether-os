import { createZodDto, zDeleteOrganizationRequest } from '@polis/core';

export class DeleteOrganizationRequest extends createZodDto(
  zDeleteOrganizationRequest,
) {}
