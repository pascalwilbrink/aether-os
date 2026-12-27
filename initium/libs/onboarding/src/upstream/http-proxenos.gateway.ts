import {
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';

import { createProxenosHttpClient, ProxenosApi } from '@initium/core';

import {
  UPSTREAM_OPTIONS,
  type UpstreamOptions,
} from './http-polis.gateway.js';
import {
  ProxenosGateway,
  type GitHubInstallation,
} from './proxenos-gateway.js';
import { upstreamCall } from './upstream-call.js';

/** `ProxenosGateway` over Proxenos's HTTP API; without `PROXENOS_URL` it's `503`. */
@Injectable()
export class HttpProxenosGateway extends ProxenosGateway {
  private readonly logger = new Logger(HttpProxenosGateway.name);
  private readonly client: ReturnType<typeof createProxenosHttpClient> | null;

  constructor(@Inject(UPSTREAM_OPTIONS) options: UpstreamOptions) {
    super();
    this.client = options.proxenosUrl
      ? createProxenosHttpClient({
          baseUrl: options.proxenosUrl,
          fetch: (input, init) =>
            fetch(input, {
              ...init,
              signal: AbortSignal.timeout(options.timeoutMs),
            }),
        })
      : null;
  }

  async installation(
    token: string,
    organizationId: string,
    installationId: string,
  ): Promise<GitHubInstallation> {
    const client = this.client;
    if (!client) {
      throw new ServiceUnavailableException(
        'Proxenos isn’t configured here (PROXENOS_URL).',
      );
    }
    const installation = await upstreamCall(
      'Proxenos',
      () =>
        ProxenosApi.getInstallation({
          client,
          auth: () => token,
          path: { organizationId, installationId },
        }),
      this.logger,
    );
    return {
      id: installation.id,
      status: installation.status,
      account: installation.account,
    };
  }
}
