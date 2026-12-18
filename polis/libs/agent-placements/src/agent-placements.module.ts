import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { DepartmentsModule } from '@polis/departments';
import { OrganizationsModule } from '@polis/organizations';
import { PersonsModule } from '@polis/persons';
import { TeamsModule } from '@polis/teams';

import { AgentPlacementEntity } from './agent-placement.entity.js';
import { AgentPlacementMapper } from './agent-placement.mapper.js';
import { AgentPlacementsController } from './agent-placements.controller.js';
import { AgentPlacementsService } from './agent-placements.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([AgentPlacementEntity]),
    OrganizationsModule,
    DepartmentsModule,
    TeamsModule,
    PersonsModule,
  ],
  controllers: [AgentPlacementsController],
  providers: [AgentPlacementsService, AgentPlacementMapper],
  exports: [AgentPlacementsService],
})
export class AgentPlacementsModule {}
