import { ErgonClient, type WorkItem } from '@kairos/automations';
import type { ServiceTokens } from '@kairos/core';
import { AutomationAccessDeniedError } from '@kairos/tenancy';

/**
 * Ergon as Kairos sees it, set up by each test: `reads` records each read
 * with the token it carried, `down` makes it unreachable, `forbidden`
 * refuses those tokens.
 */
export class FakeErgon extends ErgonClient {
  readonly workItems = new Map<string, WorkItem>();
  readonly reads: { workItemId: string; token: string }[] = [];
  readonly forbidden = new Set<string>();
  down = false;

  async getWorkItem(
    organizationId: string,
    workItemId: string,
    tokens: ServiceTokens,
  ) {
    const token = await tokens.token();
    this.reads.push({ workItemId, token });
    if (this.down) {
      throw new Error('Ergon is down');
    }
    if (this.forbidden.has(token)) {
      throw new AutomationAccessDeniedError(
        "Ergon refused the automation's service account (FORBIDDEN).",
      );
    }
    const item = this.workItems.get(workItemId);
    return item?.organizationId === organizationId ? item : null;
  }
}
