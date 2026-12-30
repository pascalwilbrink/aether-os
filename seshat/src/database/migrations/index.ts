import { Initial1795181853741 } from './1795181853741-Initial.js';
import { Embeddings1795300000000 } from './1795300000000-Embeddings.js';
import { RepositoryDocuments1795500000000 } from './1795500000000-RepositoryDocuments.js';
import { Decisions1795530000000 } from './1795530000000-Decisions.js';
import { DepartmentKnowledge1795580000000 } from './1795580000000-DepartmentKnowledge.js';
import { EpistemeKnowledge1795831500000 } from './1795831500000-EpistemeKnowledge.js';
import { AccessChanges1796500000000 } from './1796500000000-AccessChanges.js';
import { EpistemeRestricted1797600000000 } from './1797600000000-EpistemeRestricted.js';
import { RateLimitWindows1797000000000 } from './1797000000000-RateLimitWindows.js';

/** Every migration, oldest first. */
export const migrations = [
  Initial1795181853741,
  Embeddings1795300000000,
  RepositoryDocuments1795500000000,
  Decisions1795530000000,
  DepartmentKnowledge1795580000000,
  EpistemeKnowledge1795831500000,
  AccessChanges1796500000000,
  RateLimitWindows1797000000000,
  EpistemeRestricted1797600000000,
];
