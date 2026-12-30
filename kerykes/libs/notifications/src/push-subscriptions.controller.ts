import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Put,
  Query,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';

import { Authenticated, RateLimit, ZodSerializerDto } from '@kerykes/core';

import {
  ListPushSubscriptionsQuery,
  PushSubscriptionPage,
  PushSubscriptionParams,
  PushSubscriptionResponse,
  SetPushSubscriptionRequest,
} from './dto/push-subscription.dto.js';
import { PushSubscriptionsService } from './push-subscriptions.service.js';

/** `push-subscriptions.write`: more than a phone needs (../docs/push.md, Security). */
const WRITE_LIMIT = {
  name: 'push-subscriptions.write',
  limit: 30,
  windowSeconds: 3600,
  per: 'principal',
} as const;

/**
 * The caller's own push subscriptions: no organization in the path, so any
 * of the person's tokens (the service checks it's theirs, as a user).
 */
@Controller('push-subscriptions')
@Authenticated()
export class PushSubscriptionsController {
  constructor(private readonly subscriptions: PushSubscriptionsService) {}

  @Get()
  @ZodSerializerDto(PushSubscriptionPage)
  list(@Query() query: ListPushSubscriptionsQuery) {
    return this.subscriptions.list(query);
  }

  @Put(':installationId')
  @RateLimit(WRITE_LIMIT)
  @ZodSerializerDto(PushSubscriptionResponse)
  async set(
    @Param() { installationId }: PushSubscriptionParams,
    @Body() body: SetPushSubscriptionRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const { subscription, created } = await this.subscriptions.set(
      installationId,
      body,
    );
    response.status(created ? HttpStatus.CREATED : HttpStatus.OK);
    return subscription;
  }

  @Delete(':installationId')
  @RateLimit(WRITE_LIMIT)
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Param() { installationId }: PushSubscriptionParams) {
    await this.subscriptions.remove(installationId);
  }
}
