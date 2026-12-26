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
  Created,
  CurrentPrincipal,
  ZodSerializerDto,
  type Principal,
} from '@initium/core';

import {
  ApplicationParams,
  ApplicationsParams,
  ApplyPlanRequest,
  ListApplicationsQuery,
  PlanApplicationPage,
  PlanApplicationResponse,
} from './dto/plan-applications.dto.js';
import { PlanApplicationsService } from './plan-applications.service.js';

/**
 * Plan applications. Every route takes a person's token for the
 * organization; what each step makes, its owner checks with that token.
 */
@Controller('organizations/:organizationId/plan-applications')
@Authenticated()
export class PlanApplicationsController {
  constructor(private readonly applications: PlanApplicationsService) {}

  /** 201 for an application made now, 200 for the plan's earlier one. */
  @Post()
  @Created()
  @ZodSerializerDto(PlanApplicationResponse)
  async apply(
    @Param() { organizationId }: ApplicationsParams,
    @CurrentPrincipal() principal: Principal,
    @Headers('authorization') authorization: string,
    @Body() body: ApplyPlanRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const { application, created } = await this.applications.apply(
      organizationId,
      caller(principal, authorization),
      body,
    );
    response.status(created ? HttpStatus.CREATED : HttpStatus.OK);
    return application;
  }

  @Get()
  @ZodSerializerDto(PlanApplicationPage)
  list(
    @Param() { organizationId }: ApplicationsParams,
    @CurrentPrincipal() principal: Principal,
    @Query() { limit, cursor, planId }: ListApplicationsQuery,
  ) {
    return this.applications.list(organizationId, principal, planId, {
      limit,
      cursor,
    });
  }

  @Get(':applicationId')
  @ZodSerializerDto(PlanApplicationResponse)
  get(
    @Param() { organizationId, applicationId }: ApplicationParams,
    @CurrentPrincipal() principal: Principal,
  ) {
    return this.applications.findById(organizationId, applicationId, principal);
  }

  @Post(':applicationId/resume')
  @HttpCode(HttpStatus.OK)
  @ZodSerializerDto(PlanApplicationResponse)
  resume(
    @Param() { organizationId, applicationId }: ApplicationParams,
    @CurrentPrincipal() principal: Principal,
    @Headers('authorization') authorization: string,
  ) {
    return this.applications.resume(
      organizationId,
      applicationId,
      caller(principal, authorization),
    );
  }
}

function caller(principal: Principal, authorization: string) {
  return { principal, token: authorization.replace(/^Bearer\s+/i, '') };
}
