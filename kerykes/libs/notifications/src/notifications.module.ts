import { Logger, Module, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';

import { HealthRegistry, type Env } from '@kerykes/core';
import { DirectoryModule } from '@kerykes/directory';
import { MembershipsModule } from '@kerykes/memberships';

import { AccountErasure } from './account-erasure.js';
import { DigestSender } from './digest-sender.js';
import { EmailDispatcher } from './email-dispatcher.js';
import {
  EmailSender,
  LogEmailSender,
  NoEmailSender,
  SmtpEmailSender,
} from './email-sender.js';
import { EventsListener } from './events.listener.js';
import { InboxService } from './inbox.service.js';
import { InvitationEmailsService } from './invitation-emails.service.js';
import {
  EmailDeliveryEntity,
  InvitationEmailEntity,
  NotificationEntity,
  NotificationPreferenceEntity,
} from './notification.entities.js';
import { NotificationMapper } from './notification.mapper.js';
import { NotificationsController } from './notifications.controller.js';
import {
  NOTIFICATIONS_OPTIONS,
  type NotificationsOptions,
} from './notifications.options.js';
import { NotificationsService } from './notifications.service.js';
import { PreferencesController } from './preferences.controller.js';
import { PreferencesMapper } from './preferences.mapper.js';
import { PreferencesService } from './preferences.service.js';
import { PushDeliveryEntity } from './push-delivery.entity.js';
import { PushDispatcher } from './push-dispatcher.js';
import {
  FcmPushSender,
  LogPushSender,
  NoPushSender,
  PushSender,
} from './push-sender.js';
import { PushSubscriptionSweep } from './push-subscription-sweep.js';
import { PushSubscriptionEntity } from './push-subscription.entity.js';
import { PushSubscriptionsController } from './push-subscriptions.controller.js';
import { PushSubscriptionsService } from './push-subscriptions.service.js';

/** Notifications: from events to the inbox and email, as each user prefers. */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      NotificationEntity,
      EmailDeliveryEntity,
      InvitationEmailEntity,
      NotificationPreferenceEntity,
      PushSubscriptionEntity,
      PushDeliveryEntity,
    ]),
    DirectoryModule,
    MembershipsModule,
  ],
  controllers: [
    NotificationsController,
    PreferencesController,
    PushSubscriptionsController,
  ],
  providers: [
    NotificationsService,
    AccountErasure,
    InboxService,
    NotificationMapper,
    EventsListener,
    EmailDispatcher,
    DigestSender,
    InvitationEmailsService,
    PreferencesService,
    PreferencesMapper,
    PushSubscriptionsService,
    PushSubscriptionSweep,
    PushDispatcher,
    {
      provide: NOTIFICATIONS_OPTIONS,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): NotificationsOptions => ({
        emailEnabled: config.get('EMAIL_DRIVER', { infer: true }) !== 'none',
        irisUrl: config.get('IRIS_URL', { infer: true }),
        from: config.get('EMAIL_FROM', { infer: true }),
        pollIntervalMs: config.get('EMAIL_POLL_INTERVAL_MS', { infer: true }),
        maxAttempts: config.get('EMAIL_MAX_ATTEMPTS', { infer: true }),
        backoffMs: config.get('EMAIL_RETRY_BACKOFF_MS', { infer: true }),
        pushSubscriptionMaxIdleDays: config.get(
          'PUSH_SUBSCRIPTION_MAX_IDLE_DAYS',
          { infer: true },
        ),
        pushSweepIntervalMs: config.get('PUSH_SWEEP_INTERVAL_MS', {
          infer: true,
        }),
        pushEnabled: config.get('PUSH_DRIVER', { infer: true }) !== 'none',
        pushPollIntervalMs: config.get('PUSH_POLL_INTERVAL_MS', {
          infer: true,
        }),
        pushMaxAttempts: config.get('PUSH_MAX_ATTEMPTS', { infer: true }),
        pushBackoffMs: config.get('PUSH_RETRY_BACKOFF_MS', { infer: true }),
      }),
    },
    {
      provide: EmailSender,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): EmailSender => {
        const url = config.get('SMTP_URL', { infer: true });
        const from = config.get('EMAIL_FROM', { infer: true });
        switch (config.get('EMAIL_DRIVER', { infer: true })) {
          case 'smtp':
            return url ? new SmtpEmailSender(url, from) : new NoEmailSender();
          case 'log':
            if (config.get('NODE_ENV', { infer: true }) === 'production') {
              new Logger('Email').warn(
                'EMAIL_DRIVER=log: emails are written to the log, not sent',
              );
            }
            return new LogEmailSender(from);
          default:
            return new NoEmailSender();
        }
      },
    },
    {
      provide: PushSender,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): PushSender => {
        switch (config.get('PUSH_DRIVER', { infer: true })) {
          case 'fcm':
            return new FcmPushSender({
              // Required with fcm (env.ts).
              serviceAccount: config.get('FCM_SERVICE_ACCOUNT', {
                infer: true,
              })!,
              projectId: config.get('FCM_PROJECT_ID', { infer: true }),
            });
          case 'log':
            if (config.get('NODE_ENV', { infer: true }) === 'production') {
              new Logger('Push').warn(
                'PUSH_DRIVER=log: pushes are written to the log, not sent',
              );
            }
            return new LogPushSender();
          default:
            return new NoPushSender();
        }
      },
    },
  ],
  exports: [
    NotificationsService,
    EmailDispatcher,
    PushDispatcher,
    PushSubscriptionSweep,
  ],
})
export class NotificationsModule {
  constructor(
    sender: EmailSender,
    pushSender: PushSender,
    @Optional() health?: HealthRegistry,
  ) {
    // FCM: whether the service account gets a token. Not required: pushes
    // wait and are retried.
    if (pushSender instanceof FcmPushSender) {
      health?.register({
        name: 'fcm',
        required: false,
        check: () => pushSender.verify(),
      });
    }
    // The SMTP server, on /health (Krepis's HealthModule) when email is on.
    // Not required: emails wait and are retried, the inbox still works.
    if (sender instanceof SmtpEmailSender) {
      health?.register({
        name: 'smtp',
        required: false,
        check: () => sender.verify(),
      });
    }
  }
}
