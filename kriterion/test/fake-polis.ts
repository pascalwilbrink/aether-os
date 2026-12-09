import type { OrganizationState, PolisClient } from '@kriterion/tenancy';

/**
 * Polis as Kriterion sees it. Every organization is active unless a test
 * says otherwise, so tests that aren't about Polis use any IDs.
 */
export class FakePolis implements PolisClient {
  readonly suspended = new Set<string>();
  /** Organizations Polis doesn't know. */
  readonly unknown = new Set<string>();

  getOrganization(organizationId: string): Promise<OrganizationState | null> {
    if (this.unknown.has(organizationId)) {
      return Promise.resolve(null);
    }
    return Promise.resolve({
      id: organizationId,
      status: this.suspended.has(organizationId) ? 'suspended' : 'active',
    });
  }
}
