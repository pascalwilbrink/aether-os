import {
  createZodDto,
  zGetSharedStarterKitPath,
  zGetSharedStarterKitVersionPath,
  zGetSharedTemplatePath,
  zGetSharedTemplateVersionPath,
  zListSharedStarterKitsQuery,
  zListSharedStarterKitVersionsQuery,
  zListSharedTemplatesQuery,
  zListSharedTemplateVersionsQuery,
} from '@archeion/core';

// The shared catalog's routes' shapes, from the spec (one line each).

/** `:templateId`. */
export class SharedTemplateParams extends createZodDto(
  zGetSharedTemplatePath,
) {}
/** `:templateId`, `:versionId`. */
export class SharedTemplateVersionParams extends createZodDto(
  zGetSharedTemplateVersionPath,
) {}
export class ListSharedTemplatesQuery extends createZodDto(
  zListSharedTemplatesQuery,
) {}
export class ListSharedTemplateVersionsQuery extends createZodDto(
  zListSharedTemplateVersionsQuery,
) {}
/** `:starterKitId`. */
export class SharedStarterKitParams extends createZodDto(
  zGetSharedStarterKitPath,
) {}
/** `:starterKitId`, `:versionId`. */
export class SharedStarterKitVersionParams extends createZodDto(
  zGetSharedStarterKitVersionPath,
) {}
export class ListSharedStarterKitsQuery extends createZodDto(
  zListSharedStarterKitsQuery,
) {}
export class ListSharedStarterKitVersionsQuery extends createZodDto(
  zListSharedStarterKitVersionsQuery,
) {}
