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
  Redirect,
} from '@nestjs/common';

import {
  Public,
  RATE_LIMITS,
  RateLimit,
  RequirePermission,
  ZodSerializerDto,
} from '@hephaestus/core';

import {
  RoutineCredentialParams,
  RoutineCredentialResponse,
  RoutineReport,
  RoutineRunInputParams,
  RoutineRunParams,
  SetRoutineCredentialRequest,
} from './dto/routines.dto.js';
import { RoutineCredentials } from './routine-credentials.js';
import { RoutineInputs } from './routine-inputs.js';
import { RoutineRunsService } from './routine-runs.service.js';

/** A person's routine tokens (../docs/routines.md): their own only. */
@Controller('organizations/:organizationId/routine-credentials')
export class RoutineCredentialsController {
  constructor(private readonly credentials: RoutineCredentials) {}

  @Get(':routineId')
  @RequirePermission('org:read')
  @ZodSerializerDto(RoutineCredentialResponse)
  get(@Param() { routineId }: RoutineCredentialParams) {
    return this.credentials.get(routineId);
  }

  @Put(':routineId')
  @RequirePermission('org:read')
  @ZodSerializerDto(RoutineCredentialResponse)
  set(
    @Param() { routineId }: RoutineCredentialParams,
    @Body() { token }: SetRoutineCredentialRequest,
  ) {
    return this.credentials.set(routineId, token);
  }

  @Delete(':routineId')
  @RequirePermission('org:read')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Param() { routineId }: RoutineCredentialParams) {
    await this.credentials.remove(routineId);
  }
}

/** Where routines' runs report (../docs/routines.md, Reporting: callback). */
@Controller('routine-runs')
export class RoutineRunsController {
  constructor(
    private readonly runs: RoutineRunsService,
    private readonly inputs: RoutineInputs,
  ) {}

  /** No Pistis token: the run's one-time report token. */
  @Post(':routineRunId/report')
  @Public()
  @RateLimit(...RATE_LIMITS.routineReportsRefused)
  @HttpCode(HttpStatus.NO_CONTENT)
  async report(
    @Param() { routineRunId }: RoutineRunParams,
    @Headers('authorization') authorization: string | undefined,
    @Body() report: RoutineReport,
  ) {
    await this.runs.report(routineRunId, bearerOf(authorization), report);
  }

  /** A file of the run's task: a redirect to a fresh signed download. */
  @Get(':routineRunId/inputs/:fileId')
  @Public()
  @RateLimit(...RATE_LIMITS.routineInputsRefused)
  @Redirect()
  async input(
    @Param() { routineRunId, fileId }: RoutineRunInputParams,
    @Headers('authorization') authorization: string | undefined,
  ) {
    return {
      url: await this.inputs.downloadUrl(
        routineRunId,
        bearerOf(authorization),
        fileId,
      ),
      statusCode: HttpStatus.FOUND,
    };
  }
}

function bearerOf(authorization: string | undefined): string | undefined {
  return /^Bearer (\S+)$/i.exec(authorization ?? '')?.[1];
}
