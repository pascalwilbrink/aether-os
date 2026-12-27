import {
  AccessChangeEntity,
  InboxMessageEntity,
  OutboxMessageEntity,
  RateLimitWindowEntity,
} from '@aether-os/krepis';

import { AutomationRunEntity } from '../../libs/automations/src/automation-run.entity.js';
import { AutomationEntity } from '../../libs/automations/src/automation.entity.js';
import { WorkflowRunEntity } from '../../libs/automations/src/workflows/workflow-run.entity.js';
import { WorkflowTaskCancellationEntity } from '../../libs/automations/src/workflows/workflow-task-cancellation.entity.js';
import { WorkflowStepRunEntity } from '../../libs/automations/src/workflows/workflow-step-run.entity.js';
import { WorkflowVersionEntity } from '../../libs/automations/src/workflows/workflow-version.entity.js';
import { WorkflowEntity } from '../../libs/automations/src/workflows/workflow.entity.js';
import { OrganizationStateEntity } from '../../libs/tenancy/src/organization-state.entity.js';

/** Every entity, for the TypeORM CLI and the tests' schema check. */
export const entities = [
  AutomationEntity,
  AutomationRunEntity,
  WorkflowEntity,
  WorkflowVersionEntity,
  WorkflowRunEntity,
  WorkflowStepRunEntity,
  WorkflowTaskCancellationEntity,
  OrganizationStateEntity,
  OutboxMessageEntity,
  InboxMessageEntity,
  AccessChangeEntity,
  RateLimitWindowEntity,
];
