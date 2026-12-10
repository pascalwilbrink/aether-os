/** What an automation's (or a workflow's) own service account is made for. */
export interface NewAutomationAccount {
  organizationId: string;
  projectId: string;
  /** Whose account it is: an automation's, or a workflow's (runs started by hand). */
  owner: { kind: 'automation' | 'workflow'; id: string };
  /** The owner's name, for people reading the account list. */
  name: string;
}

/**
 * An automation's own service account (docs/identity.md: tasks never run
 * as a user, and every automation gets its own): made in Pistis and given
 * its roles in Polis (organization `member`, project `editor`), and
 * disabled when the automation is archived, all with **the caller's
 * token**, so Pistis and Polis check their own permissions. Their refusals
 * are `ProblemException`s with their status and code; not answering is a
 * `503`.
 */
export abstract class AutomationAccounts {
  /** The new account's ID; nothing is left enabled if a step fails. */
  abstract create(
    callerToken: string,
    account: NewAutomationAccount,
  ): Promise<string>;

  /** Idempotent. */
  abstract disable(
    callerToken: string,
    organizationId: string,
    serviceAccountId: string,
  ): Promise<void>;
}
