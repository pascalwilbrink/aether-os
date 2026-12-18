import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';

import { PersonInvitationsService } from './person-invitations.service.js';

export const INVITATION_EXPIRY_OPTIONS = Symbol('INVITATION_EXPIRY_OPTIONS');

export interface InvitationExpiryOptions {
  /** How often expired invitations are looked for; 0: never (tests call `tick`). */
  intervalMs: number;
}

/** Invitations expired in one transaction at most; the rest in the next. */
const BATCH = 100;

/**
 * Marks pending invitations past `expiresAt` as expired, with
 * `person-invitation.expired` (`../docs/invitations.md`, Expiry), every
 * `INVITATION_EXPIRY_INTERVAL_MS`, rows locked with `SKIP LOCKED` so
 * instances share the work. Applying an invitation checks `expiresAt` too,
 * so a late round never lets an expired one through.
 */
@Injectable()
export class InvitationExpiry
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(InvitationExpiry.name);
  private timer: NodeJS.Timeout | undefined;
  private ticking: Promise<unknown> | undefined;

  constructor(
    private readonly invitations: PersonInvitationsService,
    @Inject(INVITATION_EXPIRY_OPTIONS)
    private readonly options: InvitationExpiryOptions,
  ) {}

  onApplicationBootstrap(): void {
    if (this.options.intervalMs > 0) {
      this.timer = setInterval(() => {
        this.ticking ??= this.tick()
          .catch((error: unknown) =>
            this.logger.warn(
              `Expiring invitations failed: ${error instanceof Error ? error.message : String(error)}`,
            ),
          )
          .finally(() => {
            this.ticking = undefined;
          });
      }, this.options.intervalMs);
      this.timer.unref();
    }
  }

  async onApplicationShutdown(): Promise<void> {
    clearInterval(this.timer);
    await this.ticking;
  }

  /** Expires every invitation due at `now`; how many. */
  async tick(now = new Date()): Promise<number> {
    let expired = 0;
    for (;;) {
      const count = await this.invitations.expireDue(now, BATCH);
      expired += count;
      if (count < BATCH) {
        return expired;
      }
    }
  }
}
