import { Initial1796000000000 } from './1796000000000-Initial.js';
import { PolicySets1796100000000 } from './1796100000000-PolicySets.js';
import { AccessChanges1796500000000 } from './1796500000000-AccessChanges.js';
import { RateLimitWindows1797000000000 } from './1797000000000-RateLimitWindows.js';
import { PolicySetVersionRevisions1797300000000 } from './1797300000000-PolicySetVersionRevisions.js';

/** Every migration, in order (the CLI and the tests run them). */
export const migrations = [
  Initial1796000000000,
  PolicySets1796100000000,
  AccessChanges1796500000000,
  RateLimitWindows1797000000000,
  PolicySetVersionRevisions1797300000000,
];
