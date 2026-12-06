import { Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';

import { PlatformAccess, ZodSerializerDto } from '@agora/core';

import { AgentVersionsService } from './agent-versions.service.js';
import { AnnouncementResponse } from './dto/announcement.response.js';

/** Platform operators: every organization's agents and their versions, published again. */
@Controller('agents')
@PlatformAccess('platform:manage')
export class AgentsAnnounceController {
  constructor(private readonly versions: AgentVersionsService) {}

  /** The backfill for services that keep a copy of the agents and their versions (Ergon, Pylon, Hephaestus). */
  @Post('announce')
  @HttpCode(HttpStatus.OK)
  @ZodSerializerDto(AnnouncementResponse)
  async announce() {
    return { announced: await this.versions.announce() };
  }
}
