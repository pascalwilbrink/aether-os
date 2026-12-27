export interface OrganizationState {
  id: string;
  name: string;
  status: 'active' | 'suspended';
}

/**
 * Polis, as Archeion needs it: the current state of one organization, or
 * null if Polis doesn't know it. Throws `PolisUnavailableError` when Polis
 * can't be reached. An interface, so tests use a fake.
 */
export abstract class PolisClient {
  abstract getOrganization(
    organizationId: string,
  ): Promise<OrganizationState | null>;
}
