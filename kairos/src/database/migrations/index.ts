import { Initial1795074571663 } from './1795074571663-Initial.js';
import { SkippedRuns1795083000000 } from './1795083000000-SkippedRuns.js';
import { AccessChanges1796500000000 } from './1796500000000-AccessChanges.js';
import { RateLimitWindows1797000000000 } from './1797000000000-RateLimitWindows.js';
import { AutomationSchedules1797400000000 } from './1797400000000-AutomationSchedules.js';
import { AutomationOwnServiceAccounts1797600000000 } from './1797600000000-AutomationOwnServiceAccounts.js';
import { AutomationRunTaskIds1797800000000 } from './1797800000000-AutomationRunTaskIds.js';
import { Workflows1798000000000 } from './1798000000000-Workflows.js';
import { WorkflowStarts1798200000000 } from './1798200000000-WorkflowStarts.js';
import { WorkflowEventSteps1798400000000 } from './1798400000000-WorkflowEventSteps.js';

/** Every migration, oldest first. */
import { OrganizationStates1798600000000 } from './1798600000000-OrganizationStates.js';
import { ParallelSteps1798800000000 } from './1798800000000-ParallelSteps.js';

export const migrations = [
  Initial1795074571663,
  SkippedRuns1795083000000,
  AccessChanges1796500000000,
  RateLimitWindows1797000000000,
  AutomationSchedules1797400000000,
  AutomationOwnServiceAccounts1797600000000,
  AutomationRunTaskIds1797800000000,
  Workflows1798000000000,
  WorkflowStarts1798200000000,
  WorkflowEventSteps1798400000000,
  OrganizationStates1798600000000,
  ParallelSteps1798800000000,
];
