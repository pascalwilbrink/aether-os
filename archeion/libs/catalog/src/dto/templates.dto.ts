import {
  createZodDto,
  zCreateTemplatePath,
  zCreateTemplateRequest,
  zGetTemplatePath,
  zGetTemplateVersionPath,
  zListTemplatesQuery,
  zListTemplateVersionsQuery,
  zPackageRequest,
  zTemplatePage,
  zTemplateResponse,
  zTemplateVersionPage,
  zTemplateVersionResponse,
  zUpdateTemplateRequest,
} from '@archeion/core';

// The templates' routes' shapes, from the spec (one line each).

/** `:organizationId`. */
export class TemplatesParams extends createZodDto(zCreateTemplatePath) {}
/** `:organizationId`, `:templateId`. */
export class TemplateParams extends createZodDto(zGetTemplatePath) {}
/** `:organizationId`, `:templateId`, `:versionId`. */
export class TemplateVersionParams extends createZodDto(
  zGetTemplateVersionPath,
) {}
export class ListTemplatesQuery extends createZodDto(zListTemplatesQuery) {}
export class ListTemplateVersionsQuery extends createZodDto(
  zListTemplateVersionsQuery,
) {}
export class CreateTemplateRequest extends createZodDto(
  zCreateTemplateRequest,
) {}
export class UpdateTemplateRequest extends createZodDto(
  zUpdateTemplateRequest,
) {}
export class TemplatePackageRequest extends createZodDto(zPackageRequest) {}
export class TemplateResponse extends createZodDto(zTemplateResponse) {}
export class TemplatePage extends createZodDto(zTemplatePage) {}
export class TemplateVersionResponse extends createZodDto(
  zTemplateVersionResponse,
) {}
export class TemplateVersionPage extends createZodDto(zTemplateVersionPage) {}
