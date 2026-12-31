import {
  createZodDto,
  zDownloadOrganizationExportPath,
  zListOrganizationExportsQuery,
  zOrganizationExportDownload,
  zOrganizationExportPage,
  zOrganizationExportResponse,
} from '@polis/core';

export class OrganizationExportParams extends createZodDto(
  zDownloadOrganizationExportPath,
) {}

/** `?limit=&cursor=`. */
export class ListOrganizationExportsQuery extends createZodDto(
  zListOrganizationExportsQuery,
) {}

export class OrganizationExportResponse extends createZodDto(
  zOrganizationExportResponse,
) {}

export class OrganizationExportPage extends createZodDto(
  zOrganizationExportPage,
) {}

export class OrganizationExportDownload extends createZodDto(
  zOrganizationExportDownload,
) {}
