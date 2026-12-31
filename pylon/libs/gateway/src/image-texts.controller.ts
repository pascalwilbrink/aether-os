import {
  Body,
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
} from '@nestjs/common';

import {
  AccessControl,
  PlatformAccess,
  RATE_LIMITS,
  RateLimit,
  RequirePermission,
  ZodSerializerDto,
} from '@pylon/core';

import { projectCallContext } from './call-context.js';
import {
  ImageTextParams,
  ImageTextRequest,
  ImageTextResponse,
} from './dto/image-texts.dto.js';
import { ImageTextsService } from './image-texts.service.js';

/** The text in an image, charged to a project (Seshat's scanned pages). */
@Controller('organizations/:organizationId/projects/:projectId/image-texts')
export class ImageTextsController {
  constructor(
    private readonly imageTexts: ImageTextsService,
    private readonly access: AccessControl,
  ) {}

  @Post()
  @RateLimit(...RATE_LIMITS.embeddings)
  @HttpCode(HttpStatus.OK)
  @RequirePermission('model:invoke', { project: 'projectId' })
  @PlatformAccess('model:invoke')
  @ZodSerializerDto(ImageTextResponse)
  read(
    @Param() { organizationId, projectId }: ImageTextParams,
    @Body() body: ImageTextRequest,
    @Headers() headers: Record<string, string | undefined>,
  ) {
    return this.imageTexts.read(
      projectCallContext(
        this.access.principal(),
        organizationId,
        projectId,
        headers,
      ),
      body,
    );
  }
}
