import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';

import type { Env } from '@hephaestus/core';
import { AgentsModule } from '@hephaestus/agents';
import { CouncilsModule } from '@hephaestus/councils';
import { ModelGateway, ModelsModule } from '@hephaestus/models';
import { PoliciesModule, PolicyChecks } from '@hephaestus/policies';
import {
  agentTracing,
  HttpKnowledgeBase,
  KnowledgeBase,
} from '@hephaestus/runner';
import { SkillsModule, SkillsService } from '@hephaestus/skills';
import { TasksModule } from '@hephaestus/tasks';
import { TenancyModule } from '@hephaestus/tenancy';
import { ToolServersService, ToolsModule } from '@hephaestus/tools';

import { SessionAgent } from './session-agent.js';
import { CouncilPlanEntity } from './council-plan.entity.js';
import { SessionSynthesisEntity } from './session-synthesis.entity.js';
import { CouncilPlansService } from './council-plans.service.js';
import { DeliberationRoundEntity } from './deliberation-round.entity.js';
import { SessionMessageEntity } from './session-message.entity.js';
import { SessionMessagesService } from './session-messages.service.js';
import { SessionReaper } from './session-reaper.js';
import { SessionRunsService } from './session-runs.service.js';
import { PistisSessionTokens, SessionTokens } from './session-tokens.js';
import { SessionEntity } from './session.entity.js';
import { SessionMapper } from './session.mapper.js';
import { SESSION_OPTIONS, type SessionOptions } from './session.options.js';
import { MeetingSessionsController } from './meeting-sessions.controller.js';
import { AgentCallsController } from './agent-calls.controller.js';
import { SessionsController } from './sessions.controller.js';
import { SessionsService } from './sessions.service.js';
import { SessionSubjects } from './session-subjects.js';

/**
 * Sessions (../../../../docs/interaction.md): a person talking to an agent
 * over AG-UI, with a session token from Pistis. The session token and the
 * project's knowledge are ports, bound here from the configuration.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      SessionEntity,
      SessionMessageEntity,
      DeliberationRoundEntity,
      CouncilPlanEntity,
      SessionSynthesisEntity,
    ]),
    TenancyModule,
    AgentsModule,
    CouncilsModule,
    ModelsModule,
    PoliciesModule,
    ToolsModule,
    SkillsModule,
    TasksModule,
  ],
  controllers: [
    SessionsController,
    MeetingSessionsController,
    AgentCallsController,
  ],
  providers: [
    {
      provide: SESSION_OPTIONS,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): SessionOptions => ({
        idleTimeoutMs: config.get('SESSION_IDLE_TIMEOUT_MS', { infer: true }),
        runTimeoutMs: config.get('SESSION_RUN_TIMEOUT_MS', { infer: true }),
        reaperIntervalMs: config.get('SESSION_REAPER_INTERVAL_MS', {
          infer: true,
        }),
      }),
    },
    {
      provide: SessionTokens,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) =>
        new PistisSessionTokens({
          issuer: config.get('PISTIS_ISSUER', { infer: true }),
          clientId: config.get('PISTIS_CLIENT_ID', { infer: true }),
          clientSecret: config.get('PISTIS_CLIENT_SECRET', { infer: true }),
        }),
    },
    {
      // The project's knowledge, read-only, with SESHAT_URL; the
      // organization's concepts with EPISTEME_URL.
      provide: KnowledgeBase,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => {
        return HttpKnowledgeBase.from({
          seshat: config.get('SESHAT_URL', { infer: true }),
          episteme: config.get('EPISTEME_URL', { infer: true }),
        });
      },
    },
    {
      provide: SessionAgent,
      inject: [
        ModelGateway,
        ToolServersService,
        SkillsService,
        KnowledgeBase,
        PolicyChecks,
      ],
      useFactory: (
        gateway: ModelGateway,
        toolServers: ToolServersService,
        skills: SkillsService,
        knowledge: KnowledgeBase,
        policies: PolicyChecks,
      ) =>
        new SessionAgent(
          gateway,
          toolServers,
          skills,
          knowledge,
          agentTracing(process.env),
          policies,
        ),
    },
    SessionMapper,
    SessionSubjects,
    SessionMessagesService,
    SessionsService,
    SessionRunsService,
    CouncilPlansService,
    SessionReaper,
  ],
  exports: [SessionsService, SessionReaper],
})
export class SessionsModule {}
