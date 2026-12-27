import { ProblemException } from '@initium/core';
import type { GitHubInstallation, ProxenosGateway } from '@initium/onboarding';

/** Proxenos as the onboarding sees it: the organizations' GitHub installations. */
export class FakeProxenos implements ProxenosGateway {
  /** By organization, then installation ID. */
  readonly installations = new Map<string, Map<string, GitHubInstallation>>();
  readonly tokens: string[] = [];

  add(organizationId: string, installation: GitHubInstallation): void {
    const of = this.installations.get(organizationId) ?? new Map();
    of.set(installation.id, installation);
    this.installations.set(organizationId, of);
  }

  installation(
    token: string,
    organizationId: string,
    installationId: string,
  ): Promise<GitHubInstallation> {
    this.tokens.push(token);
    const found = this.installations.get(organizationId)?.get(installationId);
    if (!found) {
      return Promise.reject(
        new ProblemException(404, 'NOT_FOUND', 'Proxenos: not found', {
          upstream: 'proxenos',
        }),
      );
    }
    return Promise.resolve(structuredClone(found));
  }
}
