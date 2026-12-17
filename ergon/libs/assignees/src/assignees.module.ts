import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AgentEntity } from './agent.entity.js';
import { TenancyModule } from '@ergon/tenancy';

import { AssigneeDirectory } from './assignee-directory.service.js';
import { CouncilEntity } from './council.entity.js';
import { PersonEntity } from './person.entity.js';

/** Ergon's copies of Polis's persons and Agora's agents and councils, and Polis's teams, to assign work to. */
@Module({
  imports: [
    TypeOrmModule.forFeature([PersonEntity, AgentEntity, CouncilEntity]),
    TenancyModule,
  ],
  providers: [AssigneeDirectory],
  exports: [AssigneeDirectory],
})
export class AssigneesModule {}
