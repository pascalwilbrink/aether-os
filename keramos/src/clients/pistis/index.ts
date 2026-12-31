import { answer } from '../problem.js';
import { createClient } from './generated/client/index.js';
import { listServiceAccounts } from './generated/sdk.gen.js';
import type { ServiceAccountResponse } from './generated/types.gen.js';

/**
 * Pistis's HTTP API, generated from ../contracts/pistis.openapi.yaml
 * (`pnpm generate:api`, never edited by hand). Signing in goes through its
 * OpenID provider (`../auth/pistis.ts`); this is its `/v1` API, so far only
 * the service accounts a task runs as.
 */
export type ServiceAccount = ServiceAccountResponse;

export interface PistisApi {
  /** The organization's service accounts, every cursor followed (`member:read`). */
  serviceAccounts(
    token: string,
    organizationId: string,
  ): Promise<ServiceAccount[]>;
}

export class HttpPistisApi implements PistisApi {
  constructor(private readonly url: string) {}

  async serviceAccounts(
    token: string,
    organizationId: string,
  ): Promise<ServiceAccount[]> {
    const client = createClient({ baseUrl: this.url, auth: token });
    const items: ServiceAccount[] = [];
    let cursor: string | undefined;
    do {
      const page = await answer('Pistis', this.url, () =>
        listServiceAccounts({
          client,
          path: { organizationId },
          query: { limit: 100, cursor },
        }),
      );
      items.push(...page.items);
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    return items;
  }
}
