import type { KairosGateway } from '@initium/onboarding';

/** Kairos as Initium sees it: the projects it made an automation for, with whose token. */
export class FakeKairos implements KairosGateway {
  readonly automations: {
    token: string;
    organizationId: string;
    projectId: string;
  }[] = [];
  down = false;

  createWorkAutomation(
    token: string,
    organizationId: string,
    projectId: string,
  ): Promise<void> {
    if (this.down) return Promise.reject(new Error('Kairos is down'));
    this.automations.push({ token, organizationId, projectId });
    return Promise.resolve();
  }
}
