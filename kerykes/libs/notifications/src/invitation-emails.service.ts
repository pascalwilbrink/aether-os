import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThanOrEqual, type Repository } from 'typeorm';

import type { DomainEvent, PolisEvents } from '@kerykes/core';
import { Directory } from '@kerykes/directory';

import { invitationEmailFor } from './email-content.js';
import { EmailSender } from './email-sender.js';
import { InvitationEmailEntity } from './notification.entities.js';
import {
  NOTIFICATIONS_OPTIONS,
  type NotificationsOptions,
} from './notifications.options.js';

type InvitationCreated =
  PolisEvents.PolisEventPayloads['person-invitation.created'];

/** How long a claimed email is someone's to send, before another instance may try. */
const LEASE_MS = 5 * 60_000;
const BATCH = 20;

/**
 * Emails a person invited into an organization (`../docs/invitations.md`,
 * In Kerykes). `person-invitation.created` records one email per
 * invitation (in the inbox's transaction); `tick`, from `EmailDispatcher`,
 * sends the due ones: the address from Polis (events carry none), only
 * while the invitation is the person's current one, pending and unexpired.
 * A failed try waits the backoff, doubled each time, until the last.
 */
@Injectable()
export class InvitationEmailsService {
  private readonly logger = new Logger(InvitationEmailsService.name);

  constructor(
    @InjectRepository(InvitationEmailEntity)
    private readonly emails: Repository<InvitationEmailEntity>,
    private readonly directory: Directory,
    private readonly sender: EmailSender,
    @Inject(NOTIFICATIONS_OPTIONS)
    private readonly options: NotificationsOptions,
  ) {}

  /** Records the invitation's email; a redelivered event adds nothing. */
  async record(event: DomainEvent<InvitationCreated>): Promise<void> {
    const { payload } = event;
    if (!event.organizationId) return;
    const now = new Date();
    await this.emails
      .createQueryBuilder()
      .insert()
      .values({
        invitationId: payload.invitationId,
        organizationId: event.organizationId,
        personId: payload.personId,
        role: payload.role,
        expiresAt: new Date(payload.expiresAt),
        status: this.options.emailEnabled ? 'pending' : 'skipped',
        attempts: 0,
        nextAttemptAt: now,
        reason: this.options.emailEnabled ? null : 'email is turned off',
        sentAt: null,
        createdAt: now,
        updatedAt: now,
      })
      .orIgnore()
      .execute();
  }

  /** One round: claims what's due and sends it; how many were handled. */
  async tick(now = new Date()): Promise<number> {
    const claimed = await this.claim(now);
    for (const email of claimed) {
      await this.deliver(email, now);
    }
    return claimed.length;
  }

  private claim(now: Date): Promise<InvitationEmailEntity[]> {
    return this.emails.manager.transaction(async (manager) => {
      const repository = manager.getRepository(InvitationEmailEntity);
      const due = await repository.find({
        where: { status: 'pending', nextAttemptAt: LessThanOrEqual(now) },
        order: { nextAttemptAt: 'ASC' },
        take: BATCH,
        lock: { mode: 'pessimistic_write', onLocked: 'skip_locked' },
      });
      if (due.length > 0) {
        await repository.update(
          due.map((email) => email.invitationId),
          { nextAttemptAt: new Date(now.getTime() + LEASE_MS) },
        );
      }
      return due;
    });
  }

  private async deliver(
    email: InvitationEmailEntity,
    now: Date,
  ): Promise<void> {
    try {
      if (email.expiresAt <= now) {
        return await this.skip(email, 'the invitation expired');
      }
      const invitee = await this.directory.invitee(
        email.organizationId,
        email.personId,
      );
      if (!invitee) {
        return await this.skip(email, 'the person is gone');
      }
      if (
        invitee.invitation?.id !== email.invitationId ||
        invitee.invitation.status !== 'pending'
      ) {
        return await this.skip(email, 'the invitation is no longer pending');
      }
      const organizationName = await this.directory.organizationName(
        email.organizationId,
      );
      await this.sender.send(
        invitationEmailFor(
          email,
          invitee.email,
          organizationName,
          this.options.irisUrl,
        ),
      );
      await this.emails.update(email.invitationId, {
        status: 'sent',
        attempts: email.attempts + 1,
        reason: null,
        sentAt: new Date(),
        updatedAt: new Date(),
      });
    } catch (error) {
      const attempts = email.attempts + 1;
      const reason = error instanceof Error ? error.message : String(error);
      if (attempts >= this.options.maxAttempts) {
        this.logger.warn(
          `Email for invitation ${email.invitationId} failed for good: ${reason}`,
        );
        await this.emails.update(email.invitationId, {
          status: 'failed',
          attempts,
          reason,
          updatedAt: new Date(),
        });
        return;
      }
      await this.emails.update(email.invitationId, {
        attempts,
        reason,
        nextAttemptAt: new Date(
          now.getTime() + this.options.backoffMs * 2 ** (attempts - 1),
        ),
        updatedAt: new Date(),
      });
    }
  }

  private async skip(
    email: InvitationEmailEntity,
    reason: string,
  ): Promise<void> {
    await this.emails.update(email.invitationId, {
      status: 'skipped',
      reason,
      updatedAt: new Date(),
    });
  }
}
