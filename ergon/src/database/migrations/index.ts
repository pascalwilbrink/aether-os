import { Initial1795679064150 } from './1795679064150-Initial.js';
import { WorkItemOwners1795682125113 } from './1795682125113-WorkItemOwners.js';
import { WorkExecutions1795697760877 } from './1795697760877-WorkExecutions.js';
import { AccessChanges1796500000000 } from './1796500000000-AccessChanges.js';
import { RateLimitWindows1797000000000 } from './1797000000000-RateLimitWindows.js';
import { TeamAndCouncilAssignees1799100000000 } from './1799100000000-TeamAndCouncilAssignees.js';
import { WorkComments1799200000000 } from './1799200000000-WorkComments.js';
import { WorkArtifacts1799300000000 } from './1799300000000-WorkArtifacts.js';
import { WorkflowExecutions1799400000000 } from './1799400000000-WorkflowExecutions.js';
import { WorkHandoffs1799500000000 } from './1799500000000-WorkHandoffs.js';
import { WorkItemCreationKeys1799600000000 } from './1799600000000-WorkItemCreationKeys.js';
import { WorkQueues1799700000000 } from './1799700000000-WorkQueues.js';
import { WorkTemplates1799800000000 } from './1799800000000-WorkTemplates.js';

/** Every migration, oldest first. */
export const migrations = [
  Initial1795679064150,
  WorkItemOwners1795682125113,
  WorkExecutions1795697760877,
  AccessChanges1796500000000,
  RateLimitWindows1797000000000,
  TeamAndCouncilAssignees1799100000000,
  WorkComments1799200000000,
  WorkArtifacts1799300000000,
  WorkflowExecutions1799400000000,
  WorkHandoffs1799500000000,
  WorkItemCreationKeys1799600000000,
  WorkQueues1799700000000,
  WorkTemplates1799800000000,
];
