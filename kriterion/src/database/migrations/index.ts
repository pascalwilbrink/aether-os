import { Initial1796000000000 } from './1796000000000-Initial.js';
import { AccessChanges1796500000000 } from './1796500000000-AccessChanges.js';
import { Evaluators1796900000000 } from './1796900000000-Evaluators.js';
import { RateLimitWindows1797000000000 } from './1797000000000-RateLimitWindows.js';

/** Every migration, in order (the CLI and the tests run them). */
export const migrations = [
  Initial1796000000000,
  AccessChanges1796500000000,
  Evaluators1796900000000,
  RateLimitWindows1797000000000,
];
