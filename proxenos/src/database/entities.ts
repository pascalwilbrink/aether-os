import {
  AccessChangeEntity,
  InboxMessageEntity,
  OutboxMessageEntity,
  RateLimitWindowEntity,
} from '@aether-os/krepis';

import { ConnectRequestEntity } from '../../libs/installations/src/connect-request.entity.js';
import { InstallationEntity } from '../../libs/installations/src/installation.entity.js';
import { PullRequestEntity } from '../../libs/installations/src/pull-request.entity.js';
import { RepositoryEntity } from '../../libs/installations/src/repository.entity.js';
import { RepositoryCreationEntity } from '../../libs/installations/src/repository-creation.entity.js';
import { WebhookDeliveryEntity } from '../../libs/webhooks/src/webhook-delivery.entity.js';
import { MeetingBotEntity } from '../../libs/meeting-bots/src/meeting-bot.entity.js';
import { RecallConnectionEntity } from '../../libs/meeting-bots/src/recall-connection.entity.js';
import { RecallDeliveryEntity } from '../../libs/meeting-bots/src/recall-delivery.entity.js';
import { RepositoryLinkEntity } from '../../libs/repositories/src/repository-link.entity.js';

/** Every entity, for the TypeORM CLI and the tests' schema check. */
export const entities = [
  InstallationEntity,
  RepositoryEntity,
  ConnectRequestEntity,
  WebhookDeliveryEntity,
  RepositoryLinkEntity,
  PullRequestEntity,
  RepositoryCreationEntity,
  RecallConnectionEntity,
  MeetingBotEntity,
  RecallDeliveryEntity,
  OutboxMessageEntity,
  AccessChangeEntity,
  InboxMessageEntity,
  RateLimitWindowEntity,
];
