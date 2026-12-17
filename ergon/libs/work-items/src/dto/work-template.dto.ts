import {
  createZodDto,
  zGetWorkTemplatePath,
  zListWorkTemplatesQuery,
  zWorkFromTemplateRequest,
  zWorkTemplatePage,
  zWorkTemplateRequest,
  zWorkTemplateResponse,
  zWorkTemplateUpdate,
} from '@ergon/core';

export class WorkTemplateRequest extends createZodDto(zWorkTemplateRequest) {}
export class WorkTemplateUpdate extends createZodDto(zWorkTemplateUpdate) {}
export class WorkTemplateResponse extends createZodDto(zWorkTemplateResponse) {}
export class WorkTemplatePage extends createZodDto(zWorkTemplatePage) {}
export class WorkTemplateParams extends createZodDto(zGetWorkTemplatePath) {}
export class ListWorkTemplatesQuery extends createZodDto(
  zListWorkTemplatesQuery,
) {}
export class WorkFromTemplateRequest extends createZodDto(
  zWorkFromTemplateRequest,
) {}
