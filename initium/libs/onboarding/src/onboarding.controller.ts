import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';

import {
  Authenticated,
  CurrentPrincipal,
  Created,
  ZodSerializerDto,
  type Principal,
  RATE_LIMITS,
  RateLimit,
} from '@initium/core';

import {
  InvitationsStepRequest,
  ListOnboardingsQuery,
  GitHubStepRequest,
  ModelKeyStepRequest,
  OnboardingPage,
  OnboardingParams,
  OnboardingResponse,
  OrganizationStepRequest,
  ProjectStepRequest,
  SkipParams,
  StructureStepRequest,
} from './dto/onboarding.dto.js';
import { OnboardingService, type Caller } from './onboarding.service.js';

/**
 * Onboardings and their steps. Every route takes any valid token: an
 * onboarding is the caller's own (`OnboardingService` checks it, and that
 * the caller is a person), and the steps' permissions are Polis's and
 * Pylon's, which get the caller's token.
 */
@Controller('onboardings')
@Authenticated()
export class OnboardingController {
  constructor(private readonly onboardings: OnboardingService) {}

  @Post()
  @RateLimit(...RATE_LIMITS.onboardingsCreate)
  @Created()
  @ZodSerializerDto(OnboardingResponse)
  async start(
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) response: Response,
  ) {
    const { onboarding, created } = await this.onboardings.start(principal);
    response.status(created ? HttpStatus.CREATED : HttpStatus.OK);
    return onboarding;
  }

  @Get()
  @ZodSerializerDto(OnboardingPage)
  list(
    @CurrentPrincipal() principal: Principal,
    @Query() query: ListOnboardingsQuery,
  ) {
    return this.onboardings.list(principal, query);
  }

  @Get(':onboardingId')
  @ZodSerializerDto(OnboardingResponse)
  get(
    @Param() { onboardingId }: OnboardingParams,
    @CurrentPrincipal() principal: Principal,
  ) {
    return this.onboardings.get(onboardingId, principal);
  }

  @Post(':onboardingId/organization')
  @HttpCode(HttpStatus.OK)
  @ZodSerializerDto(OnboardingResponse)
  organization(
    @Param() { onboardingId }: OnboardingParams,
    @CurrentPrincipal() principal: Principal,
    @Headers('authorization') authorization: string,
    @Body() body: OrganizationStepRequest,
  ) {
    return this.onboardings.organization(
      onboardingId,
      caller(principal, authorization),
      body,
    );
  }

  @Post(':onboardingId/structure')
  @HttpCode(HttpStatus.OK)
  @ZodSerializerDto(OnboardingResponse)
  structure(
    @Param() { onboardingId }: OnboardingParams,
    @CurrentPrincipal() principal: Principal,
    @Headers('authorization') authorization: string,
    @Body() body: StructureStepRequest,
  ) {
    return this.onboardings.structure(
      onboardingId,
      caller(principal, authorization),
      body,
    );
  }

  @Post(':onboardingId/project')
  @HttpCode(HttpStatus.OK)
  @ZodSerializerDto(OnboardingResponse)
  project(
    @Param() { onboardingId }: OnboardingParams,
    @CurrentPrincipal() principal: Principal,
    @Headers('authorization') authorization: string,
    @Body() body: ProjectStepRequest,
  ) {
    return this.onboardings.project(
      onboardingId,
      caller(principal, authorization),
      body,
    );
  }

  @Post(':onboardingId/model-key')
  @HttpCode(HttpStatus.OK)
  @ZodSerializerDto(OnboardingResponse)
  modelKey(
    @Param() { onboardingId }: OnboardingParams,
    @CurrentPrincipal() principal: Principal,
    @Headers('authorization') authorization: string,
    @Body() body: ModelKeyStepRequest,
  ) {
    return this.onboardings.modelKey(
      onboardingId,
      caller(principal, authorization),
      body,
    );
  }

  @Post(':onboardingId/github')
  @HttpCode(HttpStatus.OK)
  @ZodSerializerDto(OnboardingResponse)
  github(
    @Param() { onboardingId }: OnboardingParams,
    @CurrentPrincipal() principal: Principal,
    @Headers('authorization') authorization: string,
    @Body() body: GitHubStepRequest,
  ) {
    return this.onboardings.github(
      onboardingId,
      caller(principal, authorization),
      body,
    );
  }

  @Post(':onboardingId/invitations')
  @HttpCode(HttpStatus.OK)
  @ZodSerializerDto(OnboardingResponse)
  invitations(
    @Param() { onboardingId }: OnboardingParams,
    @CurrentPrincipal() principal: Principal,
    @Headers('authorization') authorization: string,
    @Body() body: InvitationsStepRequest,
  ) {
    return this.onboardings.invitations(
      onboardingId,
      caller(principal, authorization),
      body,
    );
  }

  @Post(':onboardingId/steps/:step/skip')
  @HttpCode(HttpStatus.OK)
  @ZodSerializerDto(OnboardingResponse)
  skip(
    @Param() { onboardingId, step }: SkipParams,
    @CurrentPrincipal() principal: Principal,
  ) {
    return this.onboardings.skip(onboardingId, principal, step);
  }

  @Post(':onboardingId/complete')
  @HttpCode(HttpStatus.OK)
  @ZodSerializerDto(OnboardingResponse)
  complete(
    @Param() { onboardingId }: OnboardingParams,
    @CurrentPrincipal() principal: Principal,
  ) {
    return this.onboardings.complete(onboardingId, principal);
  }

  @Post(':onboardingId/abandon')
  @HttpCode(HttpStatus.OK)
  @ZodSerializerDto(OnboardingResponse)
  abandon(
    @Param() { onboardingId }: OnboardingParams,
    @CurrentPrincipal() principal: Principal,
  ) {
    return this.onboardings.abandon(onboardingId, principal);
  }
}

/** The principal and its token (Krepis has verified it), passed on to Polis and Pylon. */
function caller(principal: Principal, authorization: string): Caller {
  return { principal, token: authorization.replace(/^Bearer\s+/i, '') };
}
