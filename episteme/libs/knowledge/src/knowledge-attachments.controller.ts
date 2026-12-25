import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
} from '@nestjs/common';

import {
  Created,
  ETag,
  RequirePermission,
  ZodSerializerDto,
} from '@episteme/core';

import {
  AttachmentCreated,
  AttachmentDownload,
  AttachmentParams,
  AttachmentRequest,
  AttachmentResponse,
  ConvertRequest,
  VersionParams,
  VersionResponse,
} from './dto/knowledge.dto.js';
import { KnowledgeAttachmentsService } from './knowledge-attachments.service.js';
import { KnowledgeConversionService } from './knowledge-conversion.service.js';

/**
 * Files attached to a version, kept in Loculus. The route checks the
 * organization (`org:read`); `KnowledgeAccess` checks the resource.
 */
@Controller(
  'organizations/:organizationId/knowledge/resources/:resourceId/versions/:versionId/attachments',
)
export class KnowledgeAttachmentsController {
  constructor(
    private readonly attachments: KnowledgeAttachmentsService,
    private readonly conversion: KnowledgeConversionService,
  ) {}

  @Post()
  @Created(
    ({ attachment }, path) =>
      `${path}/${String((attachment as { id: string }).id)}`,
  )
  @RequirePermission('org:read')
  @ZodSerializerDto(AttachmentCreated)
  create(
    @Param() { organizationId, resourceId, versionId }: VersionParams,
    @Body() body: AttachmentRequest,
    @Headers('if-match') ifMatch?: string,
  ) {
    return this.attachments.create(
      organizationId,
      resourceId,
      versionId,
      body,
      ifMatch,
    );
  }

  @Delete(':attachmentId')
  @RequirePermission('org:read')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @Param()
    { organizationId, resourceId, versionId, attachmentId }: AttachmentParams,
    @Headers('if-match') ifMatch?: string,
  ): Promise<void> {
    await this.attachments.remove(
      organizationId,
      resourceId,
      versionId,
      attachmentId,
      ifMatch,
    );
  }

  @Post(':attachmentId/complete')
  @RequirePermission('org:read')
  @HttpCode(HttpStatus.OK)
  @ZodSerializerDto(AttachmentResponse)
  complete(
    @Param()
    { organizationId, resourceId, versionId, attachmentId }: AttachmentParams,
  ) {
    return this.attachments.complete(
      organizationId,
      resourceId,
      versionId,
      attachmentId,
    );
  }

  @Post(':attachmentId/convert')
  @RequirePermission('org:read')
  @HttpCode(HttpStatus.OK)
  @ZodSerializerDto(VersionResponse)
  @ETag('revision')
  convert(
    @Param()
    { organizationId, resourceId, versionId, attachmentId }: AttachmentParams,
    @Body() body: ConvertRequest,
    @Headers('if-match') ifMatch?: string,
  ) {
    return this.conversion.convert(
      organizationId,
      resourceId,
      versionId,
      attachmentId,
      body,
      ifMatch,
    );
  }

  @Get(':attachmentId/download')
  @RequirePermission('org:read')
  @ZodSerializerDto(AttachmentDownload)
  download(
    @Param()
    { organizationId, resourceId, versionId, attachmentId }: AttachmentParams,
  ) {
    return this.attachments.download(
      organizationId,
      resourceId,
      versionId,
      attachmentId,
    );
  }
}
