import type { OrganizationState, PolisClient } from '@archeion/tenancy';

/**
 * Polis as Archeion sees it. Every organization is active unless a test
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
      name: `Organization ${organizationId.slice(0, 8)}`,
      status: this.suspended.has(organizationId) ? 'suspended' : 'active',
    });
  }
}
