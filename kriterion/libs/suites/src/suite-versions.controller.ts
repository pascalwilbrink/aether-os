import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
} from '@nestjs/common';

import { Created, RequirePermission, ZodSerializerDto } from '@kriterion/core';

import { ListSuiteVersionsQuery } from './dto/list-suite-versions.query.js';
import { SuiteParams } from './dto/suite.params.js';
import { SuiteVersionPage } from './dto/suite-version-page.response.js';
import { SuiteVersionParams } from './dto/suite-version.params.js';
import { SuiteVersionRequest } from './dto/suite-version.request.js';
import { SuiteVersionResponse } from './dto/suite-version.response.js';
import {
  SuiteVersionFromTasksRequest,
  SuiteVersionFromTasksResponse,
} from './dto/suite-version-from-tasks.js';
import { SuiteVersionsService } from './suite-versions.service.js';
import { SuitesFromTasks } from './suites-from-tasks.js';

@Controller('organizations/:organizationId/suites/:suiteId/versions')
export class SuiteVersionsController {
  constructor(
    private readonly versions: SuiteVersionsService,
    private readonly fromTasks: SuitesFromTasks,
  ) {}

  @Post()
  // Found by its number, not its ID.
  @Created('version')
  @RequirePermission('org:evaluator:write')
  @ZodSerializerDto(SuiteVersionResponse)
  create(
    @Param() { organizationId, suiteId }: SuiteParams,
    @Body() body: SuiteVersionRequest,
  ) {
    return this.versions.create(organizationId, suiteId, body);
  }

  @Post('from-tasks')
  @HttpCode(HttpStatus.CREATED)
  @RequirePermission('org:evaluator:write')
  @ZodSerializerDto(SuiteVersionFromTasksResponse)
  createFromTasks(
    @Param() { organizationId, suiteId }: SuiteParams,
    @Body() body: SuiteVersionFromTasksRequest,
  ) {
    return this.fromTasks.create(organizationId, suiteId, body);
  }

  @Get()
  @RequirePermission('org:read')
  @ZodSerializerDto(SuiteVersionPage)
  list(
    @Param() { organizationId, suiteId }: SuiteParams,
    @Query() query: ListSuiteVersionsQuery,
  ) {
    return this.versions.list(organizationId, suiteId, query);
  }

  @Get(':version')
  @RequirePermission('org:read')
  @ZodSerializerDto(SuiteVersionResponse)
  findByNumber(
    @Param() { organizationId, suiteId, version }: SuiteVersionParams,
  ) {
    return this.versions.findByNumber(organizationId, suiteId, version);
  }
}
