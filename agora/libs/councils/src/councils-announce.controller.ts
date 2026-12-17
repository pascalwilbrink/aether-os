import { Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';

import { PlatformAccess, ZodSerializerDto } from '@agora/core';
import { AnnouncementResponse } from './dto/announcement.response.js';

import { CouncilsService } from './councils.service.js';

/** Platform operators: every organization's councils, published again. */
@Controller('councils')
@PlatformAccess('platform:manage')
export class CouncilsAnnounceController {
  constructor(private readonly councils: CouncilsService) {}

  /** The backfill for services that keep a copy of the councils (Ergon). */
  @Post('announce')
  @HttpCode(HttpStatus.OK)
  @ZodSerializerDto(AnnouncementResponse)
  async announce() {
    return { announced: await this.councils.announce() };
  }
}
