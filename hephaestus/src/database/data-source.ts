import 'reflect-metadata';

import { DataSource } from 'typeorm';

import {
  AccessChangeEntity,
  InboxMessageEntity,
  OutboxMessageEntity,
  postgresOptions,
  RateLimitWindowEntity,
} from '@aether-os/krepis';

import { AgentVersionEntity } from '../../libs/agents/src/agent-version.entity.js';
import { AgentEntity } from '../../libs/agents/src/agent.entity.js';
import { CouncilVersionEntity } from '../../libs/councils/src/council-version.entity.js';
import { CouncilEntity } from '../../libs/councils/src/council.entity.js';
import { OrganizationStateEntity } from '../../libs/tenancy/src/organization-state.entity.js';
import { ProjectStateEntity } from '../../libs/tenancy/src/project-state.entity.js';
import { ArtifactEntity } from '../../libs/artifacts/src/artifact.entity.js';
import { TaskTemplateVersionEntity } from '../../libs/templates/src/task-template-version.entity.js';
import { TaskTemplateEntity } from '../../libs/templates/src/task-template.entity.js';
import { SkillVersionEntity } from '../../libs/skills/src/skill-version.entity.js';
import { SkillCandidateRevisionEntity } from '../../libs/skills/src/skill-candidate-revision.entity.js';
import { SkillEntity } from '../../libs/skills/src/skill.entity.js';
import { ToolServerEntity } from '../../libs/tools/src/tool-server.entity.js';
import { ExecutionEntity } from '../../libs/runner/src/execution.entity.js';
import { ExecutionEventEntity } from '../../libs/runner/src/execution-event.entity.js';
import { ExecutionKnowledgeEntity } from '../../libs/runner/src/execution-knowledge.entity.js';
import { RoutineRunEntity } from '../../libs/runner/src/routine-run.entity.js';
import { SessionMessageEntity } from '../../libs/sessions/src/session-message.entity.js';
import { DeliberationRoundEntity } from '../../libs/sessions/src/deliberation-round.entity.js';
import { CouncilPlanEntity } from '../../libs/sessions/src/council-plan.entity.js';
import { SessionSynthesisEntity } from '../../libs/sessions/src/session-synthesis.entity.js';
import { SessionEntity } from '../../libs/sessions/src/session.entity.js';
import { TaskEntity } from '../../libs/tasks/src/task.entity.js';
import { TaskFeedbackEntity } from '../../libs/tasks/src/feedback/task-feedback.entity.js';
import { WorkspaceEntity } from '../../libs/workspaces/src/workspace.entity.js';
import { migrations } from './migrations/index.js';

/**
 * The data source the TypeORM CLI uses (`pnpm migration:run`,
 * `pnpm migration:generate`), on the compiled output in dist/. Entities are
 * listed here because the CLI doesn't run Nest's `autoLoadEntities`.
 */
try {
  process.loadEnvFile();
} catch {
  // No .env file: the environment is used as is.
}

const url = process.env.DATABASE_URL;
if (!url) {
  throw new Error('DATABASE_URL is not set (see .env.example)');
}

export default new DataSource(
  postgresOptions({
    url,
    migrations,
    entities: [
      OrganizationStateEntity,
      ProjectStateEntity,
      InboxMessageEntity,
      OutboxMessageEntity,
      AccessChangeEntity,
      RateLimitWindowEntity,
      AgentEntity,
      AgentVersionEntity,
      CouncilEntity,
      CouncilVersionEntity,
      WorkspaceEntity,
      TaskEntity,
      TaskFeedbackEntity,
      ExecutionEntity,
      ExecutionEventEntity,
      ExecutionKnowledgeEntity,
      RoutineRunEntity,
      ToolServerEntity,
      SkillEntity,
      SkillVersionEntity,
      SkillCandidateRevisionEntity,
      ArtifactEntity,
      TaskTemplateEntity,
      TaskTemplateVersionEntity,
      SessionEntity,
      SessionMessageEntity,
      DeliberationRoundEntity,
      CouncilPlanEntity,
      SessionSynthesisEntity,
    ],
  }),
);
