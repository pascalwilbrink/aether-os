import type { ErgonApi, ServiceTokens } from '@kairos/core';

/** A work item, as Ergon's API returns it. */
export type WorkItem = NonNullable<
  Awaited<ReturnType<typeof ErgonApi.getWorkItem>>['data']
>;

/**
 * Ergon, as Kairos needs it: one work item, read as the automation
 * (`tokens`: `AutomationTokens.for`, docs/identity.md, Delegation), or
 * null if Ergon doesn't have it. Throws `AutomationAccessDeniedError` when
 * Ergon refuses the automation's account, and `ErgonUnavailableError` when
 * it can't be reached (the event is then retried). An interface, so tests
 * use a fake.
 */
export abstract class ErgonClient {
  abstract getWorkItem(
    organizationId: string,
    workItemId: string,
    tokens: ServiceTokens,
  ): Promise<WorkItem | null>;
}
