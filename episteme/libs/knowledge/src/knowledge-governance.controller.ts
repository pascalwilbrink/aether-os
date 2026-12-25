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
  Put,
  Query,
} from '@nestjs/common';

import {
  Created,
  ETag,
  RequirePermission,
  ZodSerializerDto,
} from '@episteme/core';

import {
  CommentRequest,
  Dependents,
  DependentsQuery,
  RelationshipList,
  RelationshipParams,
  RelationshipRequest,
  RelationshipResponse,
  RelationshipsQuery,
  ResourceParams,
  ResourceResponse,
  ReviewScheduleRequest,
  SupersedeRequest,
} from './dto/knowledge.dto.js';
import { KnowledgeRelationshipsService } from './knowledge-relationships.service.js';
import { KnowledgeResourcesService } from './knowledge-resources.service.js';
import { KnowledgeSchedulesService } from './knowledge-schedules.service.js';

/**
 * A resource's governance over time: its review schedule and expiry,
 * confirming a review, supersession, and its links to other resources. The
 * route checks the organization (`org:read`); `KnowledgeAccess` checks the
 * resource.
 */
@Controller('organizations/:organizationId/knowledge/resources/:resourceId')
export class KnowledgeGovernanceController {
  constructor(
    private readonly schedules: KnowledgeSchedulesService,
    private readonly relationships: KnowledgeRelationshipsService,
    private readonly resources: KnowledgeResourcesService,
  ) {}

  @Put('review-schedule')
  @RequirePermission('org:read')
  @ZodSerializerDto(ResourceResponse)
  @ETag()
  setReviewSchedule(
    @Param() { organizationId, resourceId }: ResourceParams,
    @Body() body: ReviewScheduleRequest,
    @Headers('if-match') ifMatch?: string,
  ) {
    return this.schedules.setSchedule(
      organizationId,
      resourceId,
      body,
      ifMatch,
    );
  }

  @Post('confirm-review')
  @RequirePermission('org:read')
  @HttpCode(HttpStatus.OK)
  @ZodSerializerDto(ResourceResponse)
  @ETag()
  confirmReview(
    @Param() { organizationId, resourceId }: ResourceParams,
    @Body() body: CommentRequest,
    @Headers('if-match') ifMatch?: string,
  ) {
    return this.schedules.confirmReview(
      organizationId,
      resourceId,
      body,
      ifMatch,
    );
  }

  @Post('supersede')
  @RequirePermission('org:read')
  @HttpCode(HttpStatus.OK)
  @ZodSerializerDto(ResourceResponse)
  @ETag()
  async supersede(
    @Param() { organizationId, resourceId }: ResourceParams,
    @Body() body: SupersedeRequest,
    @Headers('if-match') ifMatch?: string,
  ) {
    return this.resources.presentOne(
      await this.relationships.supersede(
        organizationId,
        resourceId,
        body,
        ifMatch,
      ),
    );
  }

  @Get('relationships')
  @RequirePermission('org:read')
  @ZodSerializerDto(RelationshipList)
  listRelationships(
    @Param() { organizationId, resourceId }: ResourceParams,
    @Query() query: RelationshipsQuery,
  ) {
    return this.relationships.list(organizationId, resourceId, query);
  }

  @Post('relationships')
  @Created()
  @RequirePermission('org:read')
  @ZodSerializerDto(RelationshipResponse)
  addRelationship(
    @Param() { organizationId, resourceId }: ResourceParams,
    @Body() body: RelationshipRequest,
    @Headers('if-match') ifMatch?: string,
  ) {
    return this.relationships.add(organizationId, resourceId, body, ifMatch);
  }

  @Delete('relationships/:relationshipId')
  @RequirePermission('org:read')
  @HttpCode(HttpStatus.NO_CONTENT)
  async removeRelationship(
    @Param() { organizationId, resourceId, relationshipId }: RelationshipParams,
    @Headers('if-match') ifMatch?: string,
  ): Promise<void> {
    await this.relationships.remove(
      organizationId,
      resourceId,
      relationshipId,
      ifMatch,
    );
  }

  @Get('dependents')
  @RequirePermission('org:read')
  @ZodSerializerDto(Dependents)
  dependents(
    @Param() { organizationId, resourceId }: ResourceParams,
    @Query() query: DependentsQuery,
  ) {
    return this.relationships.dependents(
      organizationId,
      resourceId,
      query.depth,
    );
  }
}
