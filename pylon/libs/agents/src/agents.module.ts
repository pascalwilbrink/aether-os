import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AgentVersionEntity } from './agent-version.entity.js';
import { AgentEntity } from './agent.entity.js';
import { AgentsService } from './agents.service.js';

/** Pylon's copy of Agora's agents and their versions' pins (`agora.events`). */
@Module({
  imports: [TypeOrmModule.forFeature([AgentEntity, AgentVersionEntity])],
  providers: [AgentsService],
  exports: [AgentsService],
})
export class AgentsModule {}
