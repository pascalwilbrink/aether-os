import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';

import type { Env } from '@polis/core';

import { DepartmentsModule } from '@polis/departments';
import { MembershipsModule } from '@polis/memberships';
import { OrganizationsModule } from '@polis/organizations';
import { UsersModule } from '@polis/users';

import {
  INVITATION_EXPIRY_OPTIONS,
  InvitationExpiry,
} from './invitation-expiry.js';
import { InvitationsController } from './invitations.controller.js';
import { PersonDepartmentEntity } from './person-department.entity.js';
import { PersonInvitationEntity } from './person-invitation.entity.js';
import { PersonInvitationMapper } from './person-invitation.mapper.js';
import { PersonInvitationsService } from './person-invitations.service.js';
import { PersonDepartmentsService } from './person-departments.service.js';
import { PersonEntity } from './person.entity.js';
import { PersonMapper } from './person.mapper.js';
import { PersonsAnnounceController } from './persons-announce.controller.js';
import { PersonsController } from './persons.controller.js';
import { PersonsService } from './persons.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      PersonEntity,
      PersonDepartmentEntity,
      PersonInvitationEntity,
    ]),
    OrganizationsModule,
    DepartmentsModule,
    UsersModule,
    MembershipsModule,
  ],
  controllers: [
    PersonsController,
    PersonsAnnounceController,
    InvitationsController,
  ],
  providers: [
    PersonsService,
    PersonMapper,
    PersonDepartmentsService,
    PersonInvitationsService,
    PersonInvitationMapper,
    InvitationExpiry,
    {
      provide: INVITATION_EXPIRY_OPTIONS,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        intervalMs: config.get('INVITATION_EXPIRY_INTERVAL_MS', {
          infer: true,
        }),
      }),
    },
  ],
  exports: [PersonsService, PersonInvitationsService, InvitationExpiry],
})
export class PersonsModule {}
