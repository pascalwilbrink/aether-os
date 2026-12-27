/** An installation of the GitHub App, as the GitHub step records it. */
export interface GitHubInstallation {
  id: string;
  status: 'active' | 'suspended' | 'deleted';
  account: { login: string; type: 'Organization' | 'User' };
}

/**
 * Proxenos, as the onboarding uses it: reading the GitHub installation the
 * organization connected, with the person's own token (`org:read`). An
 * interface, so tests use a fake.
 */
export abstract class ProxenosGateway {
  abstract installation(
    token: string,
    organizationId: string,
    installationId: string,
  ): Promise<GitHubInstallation>;
}
