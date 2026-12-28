import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';

import { Created, RequirePermission, ZodSerializerDto } from '@agora/core';

import { CandidateReviews } from './candidate-reviews.js';
import {
  ApproveSkillCandidateRequest,
  CandidateParams,
  CandidateRevisionParams,
  CandidatesParams,
  ListSkillCandidatesQuery,
  ProposeSkillCandidateRequest,
  RejectSkillCandidateRequest,
  RequestSkillCandidateChangesRequest,
  ReviseSkillCandidateRequest,
  SettingsParams,
  SkillCandidatePage,
  SkillCandidateResponse,
  SkillCandidateRevision,
  SkillCandidateRevisionList,
  SkillEvolutionSettings,
  SkillEvolutionSettingsRequest,
  ExtractionParams,
  ExtractionsParams,
  ListSkillExtractionsQuery,
  SkillExtraction,
  SkillExtractionPage,
  SkillExtractionRequest,
} from './dto/candidate.dto.js';
import { SkillCandidatesService } from './skill-candidates.service.js';
import { SkillExtractionsService } from './skill-extractions.service.js';
import { SkillEvolutionSettingsService } from './skill-evolution-settings.service.js';

/** The organization's skill candidates and their revisions. */
@Controller('organizations/:organizationId/skill-candidates')
export class SkillCandidatesController {
  constructor(
    private readonly candidates: SkillCandidatesService,
    private readonly reviews: CandidateReviews,
  ) {}

  @Get()
  @RequirePermission('agent:read')
  @ZodSerializerDto(SkillCandidatePage)
  list(
    @Param() { organizationId }: CandidatesParams,
    @Query() query: ListSkillCandidatesQuery,
  ) {
    return this.candidates.list(organizationId, query);
  }

  @Post()
  @Created()
  @RequirePermission('agent:write')
  @ZodSerializerDto(SkillCandidateResponse)
  propose(
    @Param() { organizationId }: CandidatesParams,
    @Body() body: ProposeSkillCandidateRequest,
  ) {
    return this.candidates.propose(organizationId, body);
  }

  @Get(':candidateId')
  @RequirePermission('agent:read')
  @ZodSerializerDto(SkillCandidateResponse)
  get(@Param() { organizationId, candidateId }: CandidateParams) {
    return this.candidates.get(organizationId, candidateId);
  }

  @Get(':candidateId/revisions')
  @RequirePermission('agent:read')
  @ZodSerializerDto(SkillCandidateRevisionList)
  listRevisions(@Param() { organizationId, candidateId }: CandidateParams) {
    return this.candidates.listRevisions(organizationId, candidateId);
  }

  @Post(':candidateId/revisions')
  @Created()
  @RequirePermission('agent:write')
  @ZodSerializerDto(SkillCandidateResponse)
  revise(
    @Param() { organizationId, candidateId }: CandidateParams,
    @Body() body: ReviseSkillCandidateRequest,
  ) {
    return this.candidates.revise(organizationId, candidateId, body);
  }

  @Get(':candidateId/revisions/:revision')
  @RequirePermission('agent:read')
  @ZodSerializerDto(SkillCandidateRevision)
  getRevision(
    @Param() { organizationId, candidateId, revision }: CandidateRevisionParams,
  ) {
    return this.candidates.getRevision(organizationId, candidateId, revision);
  }

  @Post(':candidateId/approve')
  @RequirePermission('agent:publish')
  @HttpCode(HttpStatus.OK)
  @ZodSerializerDto(SkillCandidateResponse)
  approve(
    @Param() { organizationId, candidateId }: CandidateParams,
    @Body() body: ApproveSkillCandidateRequest,
  ) {
    return this.reviews.approve(organizationId, candidateId, body);
  }

  @Post(':candidateId/reject')
  @RequirePermission('agent:publish')
  @HttpCode(HttpStatus.OK)
  @ZodSerializerDto(SkillCandidateResponse)
  reject(
    @Param() { organizationId, candidateId }: CandidateParams,
    @Body() body: RejectSkillCandidateRequest,
  ) {
    return this.reviews.reject(organizationId, candidateId, body);
  }

  @Post(':candidateId/request-changes')
  @RequirePermission('agent:publish')
  @HttpCode(HttpStatus.OK)
  @ZodSerializerDto(SkillCandidateResponse)
  requestChanges(
    @Param() { organizationId, candidateId }: CandidateParams,
    @Body() body: RequestSkillCandidateChangesRequest,
  ) {
    return this.reviews.requestChanges(organizationId, candidateId, body);
  }

  @Post(':candidateId/withdraw')
  @RequirePermission('agent:write')
  @HttpCode(HttpStatus.OK)
  @ZodSerializerDto(SkillCandidateResponse)
  withdraw(@Param() { organizationId, candidateId }: CandidateParams) {
    return this.reviews.withdraw(organizationId, candidateId);
  }
}

/** Skill evolution's settings. */
@Controller('organizations/:organizationId/settings/skill-evolution')
export class SkillEvolutionSettingsController {
  constructor(private readonly settings: SkillEvolutionSettingsService) {}

  @Get()
  @RequirePermission('agent:read')
  @ZodSerializerDto(SkillEvolutionSettings)
  get(@Param() { organizationId }: SettingsParams) {
    return this.settings.get(organizationId);
  }

  @Put()
  @RequirePermission('org:manage')
  @ZodSerializerDto(SkillEvolutionSettings)
  put(
    @Param() { organizationId }: SettingsParams,
    @Body() body: SkillEvolutionSettingsRequest,
  ) {
    return this.settings.put(organizationId, body);
  }
}

/** The curator's extractions (../../../../docs/skill-evolution.md, The extraction task). */
@Controller('organizations/:organizationId/skill-extractions')
export class SkillExtractionsController {
  constructor(private readonly extractions: SkillExtractionsService) {}

  @Get()
  @RequirePermission('agent:read')
  @ZodSerializerDto(SkillExtractionPage)
  list(
    @Param() { organizationId }: ExtractionsParams,
    @Query() query: ListSkillExtractionsQuery,
  ) {
    return this.extractions.list(organizationId, query);
  }

  @Post()
  @Created()
  @RequirePermission('agent:write')
  @ZodSerializerDto(SkillExtraction)
  request(
    @Param() { organizationId }: ExtractionsParams,
    @Body() body: SkillExtractionRequest,
  ) {
    return this.extractions.request(organizationId, body);
  }

  @Get(':extractionId')
  @RequirePermission('agent:read')
  @ZodSerializerDto(SkillExtraction)
  get(@Param() { organizationId, extractionId }: ExtractionParams) {
    return this.extractions.get(organizationId, extractionId);
  }
}
