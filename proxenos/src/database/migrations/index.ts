import { Initial1795023066097 } from './1795023066097-Initial.js';
import { PullRequests1795028853653 } from './1795028853653-PullRequests.js';
import { WebhookDeliveryOrganization1795045099928 } from './1795045099928-WebhookDeliveryOrganization.js';
import { AccessChangesAndInbox1796500000000 } from './1796500000000-AccessChangesAndInbox.js';
import { RateLimitWindows1796800000000 } from './1796800000000-RateLimitWindows.js';
import { RepositoryCreations1797000000000 } from './1797000000000-RepositoryCreations.js';
import { MeetingBots1798486238471 } from './1798486238471-MeetingBots.js';

/**
 * Every migration, oldest first. Generate one with
 * `pnpm build && pnpm migration:generate src/database/migrations/<Name>`,
 * review it, and add it here. Migrations must stay compatible with the
 * previous release (expand, then contract): there are no down migrations.
 */
export const migrations = [
  Initial1795023066097,
  PullRequests1795028853653,
  WebhookDeliveryOrganization1795045099928,
  AccessChangesAndInbox1796500000000,
  RateLimitWindows1796800000000,
  RepositoryCreations1797000000000,
  MeetingBots1798486238471,
];
