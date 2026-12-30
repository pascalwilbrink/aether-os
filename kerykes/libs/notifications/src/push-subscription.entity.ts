import { Check, Column, Entity, Index, PrimaryColumn } from 'typeorm';

import type { ApiTypes } from '@kerykes/core';

export type PushPlatform = ApiTypes.PushPlatform;

/**
 * Where a person's notifications can be pushed (`../docs/push.md`, Push
 * subscriptions): one installation of the app, belonging to one user at a
 * time, and its FCM registration token. Per user, not per organization:
 * a phone gets every organization's pushes for its person. Never on an
 * event, and its token never returned.
 */
@Entity('push_subscriptions')
@Check('ck_push_subscriptions_platform', `platform IN ('android')`)
@Index('uq_push_subscriptions_installation_id', ['installationId'], {
  unique: true,
})
@Index('ix_push_subscriptions_user_id_created_at_id', [
  'userId',
  'createdAt',
  'id',
])
@Index('ix_push_subscriptions_token', ['token'])
@Index('ix_push_subscriptions_last_seen_at', ['lastSeenAt'])
export class PushSubscriptionEntity {
  @PrimaryColumn('uuid')
  id: string;

  /** The user's Pistis `sub`. */
  @Column('text')
  userId: string;

  /** A UUID the app generates once per installation. */
  @Column('uuid')
  installationId: string;

  @Column('text')
  platform: PushPlatform;

  /** The FCM registration token. */
  @Column('text')
  token: string;

  @Column('text')
  appVersion: string;

  @Column('timestamptz')
  createdAt: Date;

  /** When Kerykes last heard from it: for the sweep, never for sending. */
  @Column('timestamptz')
  lastSeenAt: Date;
}
