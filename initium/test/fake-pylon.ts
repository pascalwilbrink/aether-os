import type { ModelProvider, PylonGateway } from '@initium/onboarding';

/** Pylon as Initium sees it: the keys it was given, by organization and provider. */
export class FakePylon implements PylonGateway {
  readonly keys = new Map<string, { apiKey?: string; baseUrl?: string }>();
  readonly tokens: string[] = [];

  setOrganizationModelKey(
    token: string,
    organizationId: string,
    provider: ModelProvider,
    body: { apiKey?: string; baseUrl?: string },
  ): Promise<void> {
    this.tokens.push(token);
    this.keys.set(`${organizationId}/${provider}`, body);
    return Promise.resolve();
  }
}
