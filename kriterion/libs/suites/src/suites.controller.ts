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

import {
  Created,
  RequirePermission,
  ZodSerializerDto,
  ETag,
} from '@kriterion/core';

import { CreateSuiteRequest } from './dto/create-suite.request.js';
import { ListSuitesQuery } from './dto/list-suites.query.js';
import { SuitePage } from './dto/suite-page.response.js';
import { SuiteParams } from './dto/suite.params.js';
import { SuiteResponse } from './dto/suite.response.js';
import { SuitesParams } from './dto/suites.params.js';
import { UpdateSuiteRequest } from './dto/update-suite.request.js';
import { SuitesService } from './suites.service.js';

@Controller('organizations/:organizationId/suites')
export class SuitesController {
  constructor(private readonly suites: SuitesService) {}

  @Post()
  @Created()
  @RequirePermission('org:evaluator:write')
  @ZodSerializerDto(SuiteResponse)
  @ETag()
  create(
    @Param() { organizationId }: SuitesParams,
    @Body() body: CreateSuiteRequest,
  ) {
    return this.suites.create(organizationId, body);
  }

  @Get()
  @RequirePermission('org:read')
  @ZodSerializerDto(SuitePage)
  list(
    @Param() { organizationId }: SuitesParams,
    @Query() query: ListSuitesQuery,
  ) {
    return this.suites.list(organizationId, query);
  }

  @Get(':suiteId')
  @RequirePermission('org:read')
  @ZodSerializerDto(SuiteResponse)
  @ETag()
  findById(@Param() { organizationId, suiteId }: SuiteParams) {
    return this.suites.findById(organizationId, suiteId);
  }

  @Put(':suiteId')
  @RequirePermission('org:evaluator:write')
  @ZodSerializerDto(SuiteResponse)
  @ETag()
  update(
    @Param() { organizationId, suiteId }: SuiteParams,
    @Body() body: UpdateSuiteRequest,
  ) {
    return this.suites.update(organizationId, suiteId, body);
  }

  @Post(':suiteId/archive')
  @RequirePermission('org:evaluator:write')
  @HttpCode(HttpStatus.OK)
  @ZodSerializerDto(SuiteResponse)
  @ETag()
  archive(@Param() { organizationId, suiteId }: SuiteParams) {
    return this.suites.archive(organizationId, suiteId);
  }
}
