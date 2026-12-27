import {
  createZodDto,
  zAcceptCatalogSharePath,
  zCatalogSharePage,
  zCatalogShareResponse,
  zCreateCatalogShareRequest,
  zGetCatalogShareVersionPath,
  zListCatalogSharesPath,
  zListCatalogSharesQuery,
  zListCatalogShareVersionsQuery,
  zListStarterKitSharesQuery,
  zListTemplateSharesQuery,
  zRevokeStarterKitSharePath,
  zRevokeTemplateSharePath,
  zSharedVersionPage,
  zSharedVersionResponse,
} from '@archeion/core';

// The shares' routes' shapes, from the spec (one line each).

export class CreateCatalogShareRequest extends createZodDto(
  zCreateCatalogShareRequest,
) {}
export class CatalogShareResponse extends createZodDto(zCatalogShareResponse) {}
export class CatalogSharePage extends createZodDto(zCatalogSharePage) {}
export class ListItemSharesQuery extends createZodDto(
  zListTemplateSharesQuery,
) {}
export class ListStarterKitSharesQuery extends createZodDto(
  zListStarterKitSharesQuery,
) {}
/** `:organizationId`, `:templateId`, `:shareId`. */
export class TemplateShareParams extends createZodDto(
  zRevokeTemplateSharePath,
) {}
/** `:organizationId`, `:starterKitId`, `:shareId`. */
export class StarterKitShareParams extends createZodDto(
  zRevokeStarterKitSharePath,
) {}
/** `:organizationId`. */
export class CatalogSharesParams extends createZodDto(zListCatalogSharesPath) {}
export class ListCatalogSharesQuery extends createZodDto(
  zListCatalogSharesQuery,
) {}
/** `:organizationId`, `:shareId`. */
export class CatalogShareParams extends createZodDto(zAcceptCatalogSharePath) {}
export class ListCatalogShareVersionsQuery extends createZodDto(
  zListCatalogShareVersionsQuery,
) {}
/** `:organizationId`, `:shareId`, `:versionId`. */
export class CatalogShareVersionParams extends createZodDto(
  zGetCatalogShareVersionPath,
) {}
/** A union: serialized with the schema itself (no class extends a union). */
export const SharedVersionResponse = zSharedVersionResponse;
export class SharedVersionPage extends createZodDto(zSharedVersionPage) {}
