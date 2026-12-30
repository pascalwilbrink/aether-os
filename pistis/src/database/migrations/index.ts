import { Initial1794756941850 } from './1794756941850-Initial.js';
import { PasswordsAndOidc1794758219471 } from './1794758219471-PasswordsAndOidc.js';
import { ServiceAccounts1794780947702 } from './1794780947702-ServiceAccounts.js';
import { Outbox1795560000000 } from './1795560000000-Outbox.js';
import { UserVersions1795610000000 } from './1795610000000-UserVersions.js';
import { RootAccount1796400000000 } from './1796400000000-RootAccount.js';
import { AccessChangesAndInbox1796500000000 } from './1796500000000-AccessChangesAndInbox.js';
import { RateLimitWindows1797000000000 } from './1797000000000-RateLimitWindows.js';
import { UserEmailVerified1797600000000 } from './1797600000000-UserEmailVerified.js';
import { EmailTokens1798200000000 } from './1798200000000-EmailTokens.js';
import { ServiceAccountVersions1798800000000 } from './1798800000000-ServiceAccountVersions.js';
import { UserDeletion1799400000000 } from './1799400000000-UserDeletion.js';
import { SecondFactors1800200000000 } from './1800200000000-SecondFactors.js';
import { WebAuthnFactors1800300000000 } from './1800300000000-WebAuthnFactors.js';
import { ApiKeyScopes1803000000000 } from './1803000000000-ApiKeyScopes.js';

/**
 * Every migration, oldest first. Generate one with
 * `pnpm build && pnpm migration:generate src/database/migrations/<Name>`,
 * review it, and add it here. Migrations must stay compatible with the
 * previous release (expand, then contract): there are no down migrations.
 */
export const migrations = [
  Initial1794756941850,
  PasswordsAndOidc1794758219471,
  ServiceAccounts1794780947702,
  Outbox1795560000000,
  UserVersions1795610000000,
  RootAccount1796400000000,
  AccessChangesAndInbox1796500000000,
  RateLimitWindows1797000000000,
  UserEmailVerified1797600000000,
  EmailTokens1798200000000,
  ServiceAccountVersions1798800000000,
  UserDeletion1799400000000,
  SecondFactors1800200000000,
  WebAuthnFactors1800300000000,
  ApiKeyScopes1803000000000,
];
