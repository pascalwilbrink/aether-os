import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
} from '@nestjs/common';

import { PlatformAccess, ZodSerializerDto } from '@pistis/core';

import { UserFactorsResponse } from '../dto/user-factors.response.js';
import { UserParams } from '../dto/user.params.js';
import { UserResponse } from '../dto/user.response.js';
import { UsersService } from '../users.service.js';
import { MfaService } from './mfa.service.js';

/**
 * The operator's view of a user's second factors (`docs/mfa.md`, The
 * operator): which they have (never a secret), and a reset for a person who
 * lost them all. People manage their own on `/account/security`.
 */
@Controller('users/:userId/factors')
export class UserFactorsController {
  constructor(
    private readonly mfa: MfaService,
    private readonly users: UsersService,
  ) {}

  @Get()
  @PlatformAccess('platform:read')
  @ZodSerializerDto(UserFactorsResponse)
  async list(@Param() { userId }: UserParams) {
    const user = await this.users.findById(userId);
    if (user.status === 'deleted') {
      return { mfaEnabled: false, items: [], recoveryCodesLeft: 0 };
    }
    return this.mfa.list(userId);
  }

  @Post('reset')
  @HttpCode(HttpStatus.OK)
  @PlatformAccess('platform:manage')
  @ZodSerializerDto(UserResponse)
  reset(@Param() { userId }: UserParams) {
    return this.mfa.reset(userId);
  }
}
