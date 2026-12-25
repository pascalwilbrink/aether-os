import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  Post,
} from '@nestjs/common';

import {
  RATE_LIMITS,
  RateLimit,
  RequirePermission,
  ZodSerializerDto,
} from '@archeion/core';

import { CompositionsService } from './compositions.service.js';
import {
  CompositionParams,
  CompositionResponse,
  RenderRequest,
} from './dto/composition.dto.js';

/** Composing and rendering a template or starter kit version with parameters; nothing is kept. */
@Controller('organizations/:organizationId')
export class CompositionsController {
  constructor(private readonly compositions: CompositionsService) {}

  @Post('compositions')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('org:template:read')
  @RateLimit(...RATE_LIMITS.renders)
  @ZodSerializerDto(CompositionResponse)
  compose(@Param() params: CompositionParams, @Body() body: RenderRequest) {
    return this.compositions.compose(params.organizationId, body, false);
  }

  @Post('renders')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('org:template:read')
  @RateLimit(...RATE_LIMITS.renders)
  @ZodSerializerDto(CompositionResponse)
  render(@Param() params: CompositionParams, @Body() body: RenderRequest) {
    return this.compositions.compose(params.organizationId, body, true);
  }
}
