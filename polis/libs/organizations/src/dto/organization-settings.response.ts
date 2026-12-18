import { createZodDto, zOrganizationSettingsResponse } from '@polis/core';

export class OrganizationSettingsResponse extends createZodDto(
  zOrganizationSettingsResponse,
) {}
