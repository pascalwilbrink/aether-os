import { createZodDto, zOrganizationDeletionResponse } from '@polis/core';

export class OrganizationDeletionResponse extends createZodDto(
  zOrganizationDeletionResponse,
) {}
