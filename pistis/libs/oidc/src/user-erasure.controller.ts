import {
  Controller,
  Delete,
  HttpCode,
  HttpStatus,
  Param,
} from '@nestjs/common';

import { PlatformAccess } from '@pistis/core';
import { UserParams } from '@pistis/users';

import { AccountErasureService } from './account-erasure.service.js';

/**
 * `DELETE /v1/users/{userId}`: the platform's operator erases an account
 * for a request that comes by mail (`docs/deletion.md`). People erase their
 * own on `/account/delete`. Here, beside Pistis's Polis client, since it
 * asks Polis whether they're an organization's only owner.
 */
@Controller('users')
@PlatformAccess('platform:manage')
export class UserErasureController {
  constructor(private readonly erasure: AccountErasureService) {}

  @Delete(':userId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async erase(@Param() { userId }: UserParams): Promise<void> {
    await this.erasure.erase(userId);
  }
}
