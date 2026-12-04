import type {
  OrganizationState,
  PolisClient,
  ProjectState,
} from '@loculus/tenancy';

/**
 * Polis as Loculus sees it. Every organization and project is active unless
 * a test says otherwise, so tests that aren't about Polis use any IDs.
 */
export class FakePolis implements PolisClient {
  readonly suspended = new Set<string>();
  readonly archived = new Set<string>();
  /** Organizations and projects Polis doesn't know. */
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

  getProject(
    organizationId: string,
    projectId: string,
  ): Promise<ProjectState | null> {
    if (this.unknown.has(projectId)) {
      return Promise.resolve(null);
    }
    return Promise.resolve({
      id: projectId,
      organizationId,
      status: this.archived.has(projectId) ? 'archived' : 'active',
    });
  }
}
