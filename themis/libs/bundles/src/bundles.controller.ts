import { Controller, Get, Headers, Res } from '@nestjs/common';
import type { Response } from 'express';

import { PlatformAccess } from '@themis/core';

import { BundlesService } from './bundles.service.js';

/**
 * The platform's OPA bundle, for OPA's bundle service (`platform:read`, its
 * client `opa`). OPA sends back the `ETag` it got as `If-None-Match`, and a
 * `304` keeps the bundle it has.
 */
@Controller('bundles')
export class BundlesController {
  constructor(private readonly bundles: BundlesService) {}

  @Get('aether')
  @PlatformAccess('platform:read')
  async aether(
    @Headers('if-none-match') ifNoneMatch: string | undefined,
    @Res() response: Response,
  ): Promise<void> {
    const state = await this.bundles.state();
    const etag = `"${state.revision}"`;
    response.setHeader('ETag', etag);
    response.setHeader('Cache-Control', 'no-cache');
    if (matches(ifNoneMatch, state.revision)) {
      response.status(304).end();
      return;
    }
    const bundle = await this.bundles.bundle(state);
    response.status(200).type('application/gzip').send(bundle);
  }
}

/** Whether `If-None-Match` names the revision (quoted, weak or not). */
function matches(header: string | undefined, revision: string): boolean {
  if (!header) {
    return false;
  }
  return header
    .split(',')
    .map((tag) => tag.trim().replace(/^W\//, '').replace(/^"|"$/g, ''))
    .some((tag) => tag === revision || tag === '*');
}
