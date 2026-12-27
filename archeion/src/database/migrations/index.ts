import { Initial1796000000000 } from './1796000000000-Initial.js';
import { AccessChanges1796500000000 } from './1796500000000-AccessChanges.js';
import { RateLimitWindows1797000000000 } from './1797000000000-RateLimitWindows.js';
import { Catalog1798000000000 } from './1798000000000-Catalog.js';
import { ProvisioningPlans1799000000000 } from './1799000000000-ProvisioningPlans.js';
import { SharedPackages1799500000000 } from './1799500000000-SharedPackages.js';
import { CatalogShares1799700000000 } from './1799700000000-CatalogShares.js';

/** Every migration, in order (the CLI and the tests run them). */
export const migrations = [
  Initial1796000000000,
  AccessChanges1796500000000,
  RateLimitWindows1797000000000,
  Catalog1798000000000,
  ProvisioningPlans1799000000000,
  SharedPackages1799500000000,
  CatalogShares1799700000000,
];
