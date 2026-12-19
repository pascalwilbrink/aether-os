import { Inject, Injectable, Logger } from '@nestjs/common';

import { createKairosHttpClient, KairosApi } from '@initium/core';

import {
  UPSTREAM_OPTIONS,
  type UpstreamOptions,
} from './http-polis.gateway.js';
import { KairosGateway } from './kairos-gateway.js';
import { upstreamCall } from './upstream-call.js';

/** `KairosGateway` over Kairos's HTTP API, with the client generated from its spec. */
@Injectable()
export class HttpKairosGateway extends KairosGateway {
  private readonly logger = new Logger(HttpKairosGateway.name);
  private readonly client: ReturnType<typeof createKairosHttpClient>;

  constructor(@Inject(UPSTREAM_OPTIONS) options: UpstreamOptions) {
    super();
    this.client = createKairosHttpClient({
      baseUrl: options.kairosUrl,
      fetch: (input, init) =>
        fetch(input, {
          ...init,
          signal: AbortSignal.timeout(options.timeoutMs),
        }),
    });
  }

  async createWorkAutomation(
    token: string,
    organizationId: string,
    projectId: string,
  ): Promise<void> {
    await upstreamCall(
      'Kairos',
      () =>
        KairosApi.createAutomation({
          client: this.client,
          auth: () => token,
          path: { organizationId, projectId },
          // The same one as Iris gives a new project (ui/iris/lib/automations.ts).
          body: {
            name: 'Start agents on assigned work',
            description: 'Made with the project.',
            trigger: {
              type: 'ergon.work-assigned',
              agentId: null,
              repositoryLinkId: null,
            },
            action: {
              reviewArtifactKinds: ['*'],
              concurrency: { key: '{{workItem.id}}', policy: 'queue' },
            },
          },
        }),
      this.logger,
    );
  }
}
