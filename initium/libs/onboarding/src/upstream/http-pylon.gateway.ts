import { Inject, Injectable, Logger } from '@nestjs/common';

import { createPylonHttpClient, PylonApi } from '@initium/core';

import type { ModelProvider } from '../domain/index.js';
import {
  UPSTREAM_OPTIONS,
  type UpstreamOptions,
} from './http-polis.gateway.js';
import { PylonGateway } from './pylon-gateway.js';
import { upstreamCall } from './upstream-call.js';

/** `PylonGateway` over Pylon's HTTP API, with the client generated from its spec. */
@Injectable()
export class HttpPylonGateway extends PylonGateway {
  private readonly logger = new Logger(HttpPylonGateway.name);
  private readonly client: ReturnType<typeof createPylonHttpClient>;

  constructor(@Inject(UPSTREAM_OPTIONS) options: UpstreamOptions) {
    super();
    this.client = createPylonHttpClient({
      baseUrl: options.pylonUrl,
      fetch: (input, init) =>
        fetch(input, {
          ...init,
          signal: AbortSignal.timeout(options.timeoutMs),
        }),
    });
  }

  async setOrganizationModelKey(
    token: string,
    organizationId: string,
    provider: ModelProvider,
    body: { apiKey?: string; baseUrl?: string },
  ): Promise<void> {
    await upstreamCall(
      'Pylon',
      () =>
        PylonApi.setOrganizationModelKey({
          client: this.client,
          auth: () => token,
          path: { organizationId, provider },
          body,
        }),
      this.logger,
    );
  }
}
