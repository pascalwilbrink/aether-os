import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';

import {
  AccessControl,
  assertIfMatch,
  SecretStore,
  SecretStoreUnavailableError,
  type ApiTypes,
  type Env,
} from '@proxenos/core';
import { TenancyService } from '@proxenos/tenancy';

import {
  MeetingProviderNotConnectedError,
  RecallKeyRefusedError,
} from './meeting-bots.errors.js';
import {
  RecallApi,
  RecallUnavailableError,
  type RecallAccount,
} from './recall-api.js';
import { RecallConnectionEntity } from './recall-connection.entity.js';

/** Where an organization's Recall.ai key and webhook secret are kept. */
export const recallSecretPath = (organizationId: string) =>
  `orgs/${organizationId}/proxenos/recall`;

/** An organization's connected account and its webhook secret. */
export interface ConnectedRecall {
  account: RecallAccount;
  webhookSecret: string;
}

const unavailable = (reason: string) =>
  new ServiceUnavailableException(
    `Recall.ai's connection can't be used right now (${reason}).`,
  );

/**
 * Organizations' Recall.ai connections (`../../docs/synaxis.md`, Providers):
 * the key checked with Recall, then written with the webhook secret to
 * OpenBao; Proxenos's row says which region and the key's last four
 * characters.
 */
@Injectable()
export class RecallConnectionsService {
  private readonly publicUrl: string;

  constructor(
    @InjectRepository(RecallConnectionEntity)
    private readonly connections: Repository<RecallConnectionEntity>,
    private readonly secrets: SecretStore,
    private readonly recall: RecallApi,
    private readonly tenancy: TenancyService,
    private readonly access: AccessControl,
    config: ConfigService<Env, true>,
  ) {
    this.publicUrl = config
      .get('PROXENOS_PUBLIC_URL', { infer: true })
      .replace(/\/$/, '');
  }

  async get(organizationId: string): Promise<ApiTypes.RecallConnection> {
    const entity = await this.connections.findOneBy({ organizationId });
    return this.toResponse(organizationId, entity);
  }

  async set(
    organizationId: string,
    body: ApiTypes.RecallConnectionRequest,
  ): Promise<ApiTypes.RecallConnection> {
    await this.tenancy.assertOrganizationAcceptsWrites(organizationId);
    const existing = await this.connections.findOneBy({ organizationId });
    assertIfMatch(existing?.version ?? 0, 'The Recall.ai connection');
    const account = { region: body.region, apiKey: body.apiKey };
    let accepted: boolean;
    try {
      accepted = await this.recall.checkKey(account);
    } catch (error) {
      if (error instanceof RecallUnavailableError) {
        throw unavailable(error.message);
      }
      throw error;
    }
    if (!accepted) throw new RecallKeyRefusedError();
    try {
      await this.secrets.write(recallSecretPath(organizationId), {
        apiKey: body.apiKey,
        webhookSecret: body.webhookSecret,
      });
    } catch (error) {
      if (error instanceof SecretStoreUnavailableError) {
        throw unavailable(error.message);
      }
      throw error;
    }
    const entity = this.connections.create({
      organizationId,
      region: body.region,
      keyHint: body.apiKey.slice(-4),
      connectedBy: this.access.principal().sub,
      connectedAt: new Date(),
      version: (existing?.version ?? 0) + 1,
    });
    await this.connections.save(entity);
    return this.toResponse(organizationId, entity);
  }

  async remove(organizationId: string): Promise<void> {
    try {
      await this.secrets.delete(recallSecretPath(organizationId));
    } catch (error) {
      if (error instanceof SecretStoreUnavailableError) {
        throw unavailable(error.message);
      }
      throw error;
    }
    await this.connections.delete({ organizationId });
  }

  /** The connected account (`MEETING_PROVIDER_NOT_CONNECTED` without one). */
  async connected(organizationId: string): Promise<ConnectedRecall> {
    const found = await this.find(organizationId);
    if (!found) throw new MeetingProviderNotConnectedError(organizationId);
    return found;
  }

  /** The connected account, or null. */
  async find(organizationId: string): Promise<ConnectedRecall | null> {
    const entity = await this.connections.findOneBy({ organizationId });
    if (!entity) return null;
    let stored: Record<string, unknown> | null;
    try {
      stored = await this.secrets.read(recallSecretPath(organizationId));
    } catch (error) {
      if (error instanceof SecretStoreUnavailableError) {
        throw unavailable(error.message);
      }
      throw error;
    }
    const { apiKey, webhookSecret } = stored ?? {};
    if (typeof apiKey !== 'string' || typeof webhookSecret !== 'string') {
      return null;
    }
    return { account: { region: entity.region, apiKey }, webhookSecret };
  }

  private toResponse(
    organizationId: string,
    entity: RecallConnectionEntity | null,
  ): ApiTypes.RecallConnection {
    return {
      organizationId,
      provider: 'recall',
      connected: entity !== null,
      region: (entity?.region ?? null) as ApiTypes.RecallConnection['region'],
      keyHint: entity?.keyHint ?? null,
      webhookUrl: `${this.publicUrl}/v1/webhooks/recall/${organizationId}`,
      connectedBy: entity?.connectedBy ?? null,
      connectedAt: entity?.connectedAt.toISOString() ?? null,
      version: entity?.version ?? 0,
    };
  }
}
