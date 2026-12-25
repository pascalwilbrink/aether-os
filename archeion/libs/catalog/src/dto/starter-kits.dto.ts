import {
  createZodDto,
  zCreateStarterKitPath,
  zCreateStarterKitRequest,
  zGetStarterKitPath,
  zGetStarterKitVersionPath,
  zListStarterKitsQuery,
  zListStarterKitVersionsQuery,
  zPackageRequest,
  zStarterKitPage,
  zStarterKitResponse,
  zStarterKitVersionPage,
  zStarterKitVersionResponse,
  zUpdateStarterKitRequest,
} from '@archeion/core';

// The starter kits' routes' shapes, from the spec (one line each).

/** `:organizationId`. */
export class StarterKitsParams extends createZodDto(zCreateStarterKitPath) {}
/** `:organizationId`, `:starterKitId`. */
export class StarterKitParams extends createZodDto(zGetStarterKitPath) {}
/** `:organizationId`, `:starterKitId`, `:versionId`. */
export class StarterKitVersionParams extends createZodDto(
  zGetStarterKitVersionPath,
) {}
export class ListStarterKitsQuery extends createZodDto(zListStarterKitsQuery) {}
export class ListStarterKitVersionsQuery extends createZodDto(
  zListStarterKitVersionsQuery,
) {}
export class CreateStarterKitRequest extends createZodDto(
  zCreateStarterKitRequest,
) {}
export class UpdateStarterKitRequest extends createZodDto(
  zUpdateStarterKitRequest,
) {}
export class StarterKitPackageRequest extends createZodDto(zPackageRequest) {}
export class StarterKitResponse extends createZodDto(zStarterKitResponse) {}
export class StarterKitPage extends createZodDto(zStarterKitPage) {}
export class StarterKitVersionResponse extends createZodDto(
  zStarterKitVersionResponse,
) {}
export class StarterKitVersionPage extends createZodDto(
  zStarterKitVersionPage,
) {}
