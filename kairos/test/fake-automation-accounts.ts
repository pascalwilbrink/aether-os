import { ServiceUnavailableException } from '@nestjs/common';
import { v7 as uuidv7 } from 'uuid';

import { ProblemException } from '@kairos/core';
import { AutomationAccounts, type NewAutomationAccount } from '@kairos/tenancy';

/**
 * Pistis and Polis as automations' own service accounts see them: records
 * every call with the token it carried; `refuse` makes the next calls
 * refused as Pistis would, `down` unreachable.
 */
export class FakeAutomationAccounts extends AutomationAccounts {
  readonly created: (NewAutomationAccount & {
    token: string;
    serviceAccountId: string;
  })[] = [];
  readonly disabled: { token: string; serviceAccountId: string }[] = [];
  refuse = false;
  down = false;

  create(token: string, account: NewAutomationAccount): Promise<string> {
    this.fail();
    const serviceAccountId = uuidv7();
    this.created.push({ ...account, token, serviceAccountId });
    return Promise.resolve(serviceAccountId);
  }

  disable(
    token: string,
    _organizationId: string,
    serviceAccountId: string,
  ): Promise<void> {
    this.fail();
    this.disabled.push({ token, serviceAccountId });
    return Promise.resolve();
  }

  private fail(): void {
    if (this.down) {
      throw new ServiceUnavailableException("Pistis can't be reached.");
    }
    if (this.refuse) {
      throw new ProblemException(
        403,
        'FORBIDDEN',
        'Pistis: service-account:manage is needed.',
        { upstream: 'pistis' },
      );
    }
  }
}
