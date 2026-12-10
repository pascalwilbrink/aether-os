import { ServiceUnavailableException } from '@nestjs/common';

import { ServiceTokens } from '@kairos/core';
import {
  AutomationAccessDeniedError,
  AutomationTokens,
  type AutomationIdentity,
} from '@kairos/tenancy';

/**
 * Pistis's automation tokens: `automation:<automation>:<service account>`
 * (readable in assertions); `refused` service accounts get none, `down`
 * makes Pistis unreachable.
 */
export class FakeAutomationTokens extends AutomationTokens {
  readonly refused = new Set<string>();
  down = false;

  static tokenOf(automationId: string, serviceAccountId: string): string {
    return `automation:${automationId}:${serviceAccountId}`;
  }

  for(automation: AutomationIdentity): ServiceTokens {
    const fake = this;
    return new (class extends ServiceTokens {
      token(): Promise<string> {
        if (fake.down) {
          return Promise.reject(
            new ServiceUnavailableException('Pistis is down'),
          );
        }
        if (fake.refused.has(automation.serviceAccountId)) {
          return Promise.reject(
            new AutomationAccessDeniedError(
              'Pistis refused a token (invalid_grant).',
            ),
          );
        }
        return Promise.resolve(
          FakeAutomationTokens.tokenOf(
            automation.automationId,
            automation.serviceAccountId,
          ),
        );
      }
    })();
  }
}
