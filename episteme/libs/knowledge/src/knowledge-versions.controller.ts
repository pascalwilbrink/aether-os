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
  PlatformAccess,
  RequirePermission,
  Created,
  ZodSerializerDto,
  ETag,
} from '@episteme/core';

import {
  CommentRequest,
  DecisionRequest,
  DiffQuery,
  PageQuery,
  ResourceParams,
  ReviewPage,
  VersionCreateRequest,
  VersionDiff,
  VersionPage,
  VersionParams,
  VersionResponse,
  VersionUpdateRequest,
} from './dto/knowledge.dto.js';
import { KnowledgeReviewsService } from './knowledge-reviews.service.js';
import { KnowledgeVersionsService } from './knowledge-versions.service.js';

/** A resource's versions, their review and their publication. */
@Controller(
  'organizations/:organizationId/knowledge/resources/:resourceId/versions',
)
export class KnowledgeVersionsController {
  constructor(
    private readonly versions: KnowledgeVersionsService,
    private readonly reviews: KnowledgeReviewsService,
  ) {}

  @Get()
  @RequirePermission('org:read')
  @ZodSerializerDto(VersionPage)
  list(
    @Param() { organizationId, resourceId }: ResourceParams,
    @Query() query: PageQuery,
  ) {
    return this.versions.list(organizationId, resourceId, query);
  }

  @Post()
  @Created()
  @RequirePermission('org:read')
  @ZodSerializerDto(VersionResponse)
  @ETag('revision')
  create(
    @Param() { organizationId, resourceId }: ResourceParams,
    @Body() body: VersionCreateRequest,
  ) {
    return this.versions.create(organizationId, resourceId, body);
  }

  @Get(':versionId')
  @RequirePermission('org:read')
  // Seshat reads the content it indexes.
  @PlatformAccess('platform:read')
  @ZodSerializerDto(VersionResponse)
  @ETag('revision')
  get(@Param() { organizationId, resourceId, versionId }: VersionParams) {
    return this.versions.get(organizationId, resourceId, versionId);
  }

  @Put(':versionId')
  @RequirePermission('org:read')
  @ZodSerializerDto(VersionResponse)
  @ETag('revision')
  update(
    @Param() { organizationId, resourceId, versionId }: VersionParams,
    @Body() body: VersionUpdateRequest,
    @Headers('if-match') ifMatch?: string,
  ) {
    return this.versions.update(
      organizationId,
      resourceId,
      versionId,
      body,
      ifMatch,
    );
  }

  @Get(':versionId/diff')
  @RequirePermission('org:read')
  @ZodSerializerDto(VersionDiff)
  diff(
    @Param() { organizationId, resourceId, versionId }: VersionParams,
    @Query() { against }: DiffQuery,
  ) {
    return this.versions.diff(organizationId, resourceId, versionId, against);
  }

  @Post(':versionId/submit')
  @RequirePermission('org:read')
  @HttpCode(HttpStatus.OK)
  @ZodSerializerDto(VersionResponse)
  @ETag('revision')
  submit(
    @Param() { organizationId, resourceId, versionId }: VersionParams,
    @Body() body: CommentRequest,
    @Headers('if-match') ifMatch?: string,
  ) {
    return this.reviews.submit(
      organizationId,
      resourceId,
      versionId,
      body,
      ifMatch,
    );
  }

  @Post(':versionId/withdraw')
  @RequirePermission('org:read')
  @HttpCode(HttpStatus.OK)
  @ZodSerializerDto(VersionResponse)
  @ETag('revision')
  withdraw(
    @Param() { organizationId, resourceId, versionId }: VersionParams,
    @Body() body: CommentRequest,
  ) {
    return this.reviews.withdraw(organizationId, resourceId, versionId, body);
  }

  @Post(':versionId/decisions')
  @RequirePermission('org:read')
  @HttpCode(HttpStatus.OK)
  @ZodSerializerDto(VersionResponse)
  @ETag('revision')
  decide(
    @Param() { organizationId, resourceId, versionId }: VersionParams,
    @Body() body: DecisionRequest,
  ) {
    return this.reviews.decide(organizationId, resourceId, versionId, body);
  }

  @Get(':versionId/reviews')
  @RequirePermission('org:read')
  @ZodSerializerDto(ReviewPage)
  listReviews(
    @Param() { organizationId, resourceId, versionId }: VersionParams,
    @Query() query: PageQuery,
  ) {
    return this.reviews.list(organizationId, resourceId, versionId, query);
  }

  @Post(':versionId/publish')
  @RequirePermission('org:read')
  @HttpCode(HttpStatus.OK)
  @ZodSerializerDto(VersionResponse)
  @ETag('revision')
  publish(
    @Param() { organizationId, resourceId, versionId }: VersionParams,
    @Body() body: CommentRequest,
  ) {
    return this.reviews.publish(organizationId, resourceId, versionId, body);
  }
}
