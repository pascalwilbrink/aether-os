import type { ServiceAccount } from "./api/pistis";
import type { ProjectMembership } from "./api/polis";

/**
 * Service accounts a task in the project can run as: active, and with a
 * role in the project (Pistis's task token needs one).
 */
export function runnableServiceAccounts(
  accounts: ServiceAccount[],
  grants: ProjectMembership[],
): ServiceAccount[] {
  const granted = new Set(
    grants
      .filter((grant) => grant.subjectType === "service_account")
      .map((grant) => grant.subject),
  );
  return accounts.filter(
    (account) => account.status === "active" && granted.has(account.id),
  );
}
