import type { ServiceTokens } from '@kairos/core';

/** Whom an automation token acts as, and for what. */
export interface AutomationIdentity {
  organizationId: string;
  projectId: string;
  automationId: string;
  /** The service account the automation runs as (`action.serviceAccountId`). */
  serviceAccountId: string;
}

/**
 * Pistis refused a token for the automation's service account (disabled,
 * no role in the project, another organization's), or a service refused
 * what it asked for: not something retrying fixes.
 */
export class AutomationAccessDeniedError extends Error {
  constructor(readonly reason: string) {
    super(reason);
    this.name = 'AutomationAccessDeniedError';
  }
}

/**
 * Delegation (docs/identity.md): tokens that act for an automation, `sub`
 * its service account and `act` Kairos, limited to its project. Kairos
 * reads what an automation fires on with them, never with its own token
 * (platform services act on an organization only through token exchange).
 *
 * `for` gives a token source like Kairos's own (`ServiceTokens`): cached
 * until shortly before it expires, `invalidate` after a refusal. Its
 * `token()` throws `AutomationAccessDeniedError` when Pistis refuses the
 * account, and a `503` when Pistis doesn't answer.
 */
export abstract class AutomationTokens {
  abstract for(automation: AutomationIdentity): ServiceTokens;
}
