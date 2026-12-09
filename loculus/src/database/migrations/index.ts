import { Initial1795138973918 } from './1795138973918-Initial.js';
import { PendingFilesIndex1795800000000 } from './1795800000000-PendingFilesIndex.js';
import { RateLimitWindows1797000000000 } from './1797000000000-RateLimitWindows.js';
import { AccessChanges1797100000000 } from './1797100000000-AccessChanges.js';

/** Every migration, oldest first. */
export const migrations = [
  Initial1795138973918,
  PendingFilesIndex1795800000000,
  RateLimitWindows1797000000000,
  AccessChanges1797100000000,
];
