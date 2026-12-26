import { Initial1795900000000 } from './1795900000000-Initial.js';
import { AccessChanges1796500000000 } from './1796500000000-AccessChanges.js';
import { RateLimitWindows1797000000000 } from './1797000000000-RateLimitWindows.js';
import { PlanApplications1799000000000 } from './1799000000000-PlanApplications.js';

/** Every migration, in order (the CLI and the tests run them). */
export const migrations = [
  Initial1795900000000,
  AccessChanges1796500000000,
  RateLimitWindows1797000000000,
  PlanApplications1799000000000,
];
