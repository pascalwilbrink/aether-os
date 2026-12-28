import { Initial1796000000000 } from './1796000000000-Initial.js';
import { AccessChanges1796500000000 } from './1796500000000-AccessChanges.js';
import { Evaluators1796900000000 } from './1796900000000-Evaluators.js';
import { RateLimitWindows1797000000000 } from './1797000000000-RateLimitWindows.js';
import { Evaluations1797200000000 } from './1797200000000-Evaluations.js';
import { EvaluatorVersionRevisions1797300000000 } from './1797300000000-EvaluatorVersionRevisions.js';
import { EvaluationCancelAndCost1797500000000 } from './1797500000000-EvaluationCancelAndCost.js';
import { TaskOutcomes1801600000000 } from './1801600000000-TaskOutcomes.js';
import { AgentVersionRegressions1801700000000 } from './1801700000000-AgentVersionRegressions.js';
import { OutcomeCosts1801800000000 } from './1801800000000-OutcomeCosts.js';
import { OutcomeAnnouncements1801900000000 } from './1801900000000-OutcomeAnnouncements.js';
import { EvaluationComparisons1802000000000 } from './1802000000000-EvaluationComparisons.js';
import { HeldOutCases1802100000000 } from './1802100000000-HeldOutCases.js';
import { SkillSignals1802200000000 } from './1802200000000-SkillSignals.js';
import { SuiteSourceCommands1802300000000 } from './1802300000000-SuiteSourceCommands.js';
import { LeftOutCases1802600000000 } from './1802600000000-LeftOutCases.js';

/** Every migration, in order (the CLI and the tests run them). */
export const migrations = [
  Initial1796000000000,
  AccessChanges1796500000000,
  Evaluators1796900000000,
  RateLimitWindows1797000000000,
  Evaluations1797200000000,
  EvaluatorVersionRevisions1797300000000,
  EvaluationCancelAndCost1797500000000,
  TaskOutcomes1801600000000,
  AgentVersionRegressions1801700000000,
  OutcomeCosts1801800000000,
  OutcomeAnnouncements1801900000000,
  EvaluationComparisons1802000000000,
  HeldOutCases1802100000000,
  SkillSignals1802200000000,
  SuiteSourceCommands1802300000000,
  LeftOutCases1802600000000,
];
