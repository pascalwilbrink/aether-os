import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';

import {
  Created,
  ETag,
  RequirePermission,
  ZodSerializerDto,
} from '@ergon/core';

import { OrganizationParams, WorkItemResponse } from './dto/work-item.dto.js';
import {
  ListWorkTemplatesQuery,
  WorkFromTemplateRequest,
  WorkTemplatePage,
  WorkTemplateParams,
  WorkTemplateRequest,
  WorkTemplateResponse,
  WorkTemplateUpdate,
} from './dto/work-template.dto.js';
import { WorkTemplatesService } from './work-templates.service.js';

/**
 * Work templates. The route only checks the organization (`org:read`); the
 * template's project decides the rest (`WorkTemplatesService`).
 */
@Controller('organizations/:organizationId/work-templates')
export class WorkTemplatesController {
  constructor(private readonly templates: WorkTemplatesService) {}

  @Get()
  @RequirePermission('org:read')
  @ZodSerializerDto(WorkTemplatePage)
  list(
    @Param() { organizationId }: OrganizationParams,
    @Query() query: ListWorkTemplatesQuery,
  ) {
    return this.templates.list(organizationId, query);
  }

  @Post()
  @Created()
  @RequirePermission('org:read')
  @ZodSerializerDto(WorkTemplateResponse)
  @ETag()
  create(
    @Param() { organizationId }: OrganizationParams,
    @Body() body: WorkTemplateRequest,
  ) {
    return this.templates.create(organizationId, body);
  }

  @Get(':templateId')
  @RequirePermission('org:read')
  @ZodSerializerDto(WorkTemplateResponse)
  @ETag()
  get(@Param() { organizationId, templateId }: WorkTemplateParams) {
    return this.templates.get(organizationId, templateId);
  }

  @Put(':templateId')
  @RequirePermission('org:read')
  @ZodSerializerDto(WorkTemplateResponse)
  @ETag()
  update(
    @Param() { organizationId, templateId }: WorkTemplateParams,
    @Body() body: WorkTemplateUpdate,
    @Headers('if-match') ifMatch?: string,
  ) {
    return this.templates.update(organizationId, templateId, body, ifMatch);
  }

  @Post(':templateId/archive')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('org:read')
  @ZodSerializerDto(WorkTemplateResponse)
  @ETag()
  archive(@Param() { organizationId, templateId }: WorkTemplateParams) {
    return this.templates.archive(organizationId, templateId);
  }

  @Post(':templateId/work-items')
  // The work item's own location, not the template's.
  @Created((body: { id?: string }, path: string) =>
    body.id
      ? path.replace(
          /work-templates\/[^/]+\/work-items$/,
          `work-items/${body.id}`,
        )
      : undefined,
  )
  @RequirePermission('org:read')
  @ZodSerializerDto(WorkItemResponse)
  @ETag()
  instantiate(
    @Param() { organizationId, templateId }: WorkTemplateParams,
    @Body() body: WorkFromTemplateRequest,
  ) {
    return this.templates.instantiate(organizationId, templateId, body);
  }
}
