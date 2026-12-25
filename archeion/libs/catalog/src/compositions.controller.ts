import {
  Body,
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
} from '@nestjs/common';

import {
  PlatformAccess,
  RATE_LIMITS,
  RateLimit,
  RequirePermission,
  ZodSerializerDto,
} from '@archeion/core';

import { CompositionsService } from './compositions.service.js';
import {
  CompositionParams,
  CompositionResponse,
  RenderQuery,
  RenderRequest,
} from './dto/composition.dto.js';

/**
 * Composing and rendering a template or starter kit version with
 * parameters; nothing is kept but a render's zip (`as=zip`), in a project's
 * files with the caller's own token. Platform services compose with
 * `platform:read` (Hephaestus checking a scaffold).
 */
@Controller('organizations/:organizationId')
export class CompositionsController {
  constructor(private readonly compositions: CompositionsService) {}

  @Post('compositions')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('org:template:read')
  @PlatformAccess('platform:read')
  @RateLimit(...RATE_LIMITS.renders)
  @ZodSerializerDto(CompositionResponse)
  compose(@Param() params: CompositionParams, @Body() body: RenderRequest) {
    return this.compositions.compose(
      params.organizationId,
      body,
      'composition',
    );
  }

  @Post('renders')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('org:template:read')
  @RateLimit(...RATE_LIMITS.renders)
  @ZodSerializerDto(CompositionResponse)
  render(
    @Param() params: CompositionParams,
    @Query() query: RenderQuery,
    @Body() body: RenderRequest,
    @Headers('authorization') authorization: string,
  ) {
    return query.as === 'zip'
      ? this.compositions.compose(
          params.organizationId,
          body,
          'zip',
          authorization.replace(/^Bearer\s+/i, ''),
        )
      : this.compositions.compose(params.organizationId, body, 'inline');
  }
}
