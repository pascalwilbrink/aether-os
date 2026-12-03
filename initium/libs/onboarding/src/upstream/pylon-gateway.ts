import type { ModelProvider } from '../domain/index.js';

/**
 * Pylon, as Initium uses it: the organization's model key, stored with the
 * person's own token (Pylon checks `org:secret:write` and keeps it in
 * OpenBao). An interface, so tests use a fake.
 */
export abstract class PylonGateway {
  abstract setOrganizationModelKey(
    token: string,
    organizationId: string,
    provider: ModelProvider,
    body: { apiKey?: string; baseUrl?: string },
  ): Promise<void>;
}
