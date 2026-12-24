import { Controller, Get } from '@nestjs/common';

import { Authenticated, ZodSerializerDto } from '@polis/core';

import { RolesResponse } from './roles.response.js';
import { RolesService } from './roles.service.js';

/** The fixed roles and their permissions, for anyone signed in. */
@Controller('roles')
@Authenticated()
export class RolesController {
  constructor(private readonly roles: RolesService) {}

  @Get()
  @ZodSerializerDto(RolesResponse)
  list() {
    return this.roles.roles();
  }
}
