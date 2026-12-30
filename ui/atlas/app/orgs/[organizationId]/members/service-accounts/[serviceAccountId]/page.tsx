import { Suspense } from "react";

import { KeyIcon } from "@aether-os/design";

import { apiKeyScopeLabel, isExpired, sortedKeys } from "@/lib/api-keys";
import { listAgents } from "@/lib/api/agora";
import {
  getServiceAccount,
  listApiKeys,
  listOrganizationUsers,
} from "@/lib/api/pistis";
import { listMemberships, listProjects } from "@/lib/api/polis";
import { requireAdmin } from "@/lib/auth/current";
import { relativeDays } from "@/lib/invitations";
import { tintOf } from "@/lib/lists";
import { highestRole, ORGANIZATION_ROLES } from "@/lib/members";
import { orgPath, orNotFound } from "@/lib/pages";

import { ActionButton } from "../../../../../components/action-button";
import {
  BackLink,
  Badge,
  DetailHeader,
  DetailSkeleton,
  Empty,
  Panel,
  shortDate,
} from "../../../../../components/detail";
import { createApiKeyAction, revokeApiKeyAction } from "./actions";
import { NewApiKeyForm } from "./new-api-key-form";

type Props =
  PageProps<"/orgs/[organizationId]/members/service-accounts/[serviceAccountId]">;

/**
 * A service account and its API keys (Pistis): what each is for, when it was
 * made and by whom, when it was last used and when it expires; revoking one,
 * and a new one, whose key is shown once.
 */
export default function ServiceAccountPage({ params }: Props) {
  return (
    <Suspense fallback={<DetailSkeleton label="Loading the service account" />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<Props, "params">) {
  const { organizationId, serviceAccountId } = await params;
  const base = orgPath(
    organizationId,
    `/members/service-accounts/${serviceAccountId}`,
  );
  const { accessToken: token } = await requireAdmin(organizationId, base);
  const account = await orNotFound(
    getServiceAccount(token, organizationId, serviceAccountId),
  );
  const [keys, users, memberships, projects, agents] = await Promise.all([
    listApiKeys(token, organizationId, serviceAccountId),
    listOrganizationUsers(token, organizationId),
    listMemberships(token, organizationId, "service_account"),
    listProjects(token, organizationId),
    listAgents(token, organizationId),
  ]);
  const projectName = new Map(projects.map((p) => [p.id, p.name]));
  const agentName = new Map(agents.map((a) => [a.id, a.name]));
  const now = new Date();
  const active = account.status === "active";
  const membership = memberships.find((m) => m.subject === account.id);
  const role = membership ? highestRole(membership.roles) : null;
  const roleLabel = ORGANIZATION_ROLES.find(
    (entry) => entry.role === role,
  )?.label;
  const nameOf = new Map(users.map((user) => [user.id, user.displayName]));

  return (
    <div className="space-y-8">
      <BackLink
        href={orgPath(organizationId, "/members")}
        label="Users & accounts"
      />

      <DetailHeader
        Icon={KeyIcon}
        tint={tintOf(account.id)}
        name={account.name}
        status="active"
        badge={active ? undefined : <Badge>Disabled</Badge>}
        description={account.description}
        meta={[
          roleLabel ? `${roleLabel} of the organization` : "No role",
          "Service account in Pistis",
        ]}
      />

      <Panel
        title={`API keys (${keys.length})`}
        description="Each key lets a script or integration act as this service account: exchanged for an access token, it has the account's roles. Revoke a key as soon as it's no longer needed or may have leaked."
      >
        {keys.length === 0 ? (
          <Empty>No API keys yet.</Empty>
        ) : (
          <ul className="divide-y divide-zinc-200 border-t border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
            {sortedKeys(keys, now).map((key) => {
              const expired = isExpired(key, now);
              return (
                <li
                  key={key.id}
                  className="flex flex-wrap items-center justify-between gap-4 px-6 py-3.5"
                >
                  <div className="min-w-0 text-sm">
                    <p className="flex flex-wrap items-center gap-2 font-medium">
                      {key.name}
                      <code className="text-xs font-normal text-zinc-500">
                        {key.prefix}…
                      </code>
                      {expired ? <Badge>Expired</Badge> : null}
                    </p>
                    <p className="text-zinc-500">
                      Created {shortDate(key.createdAt)}
                      {nameOf.get(key.createdBy)
                        ? ` by ${nameOf.get(key.createdBy)}`
                        : ""}
                      {" · "}
                      {key.lastUsedAt
                        ? `last used ${relativeDays(key.lastUsedAt, now)}`
                        : "never used"}
                      {" · "}
                      {key.expiresAt
                        ? `${expired ? "expired" : "expires"} ${shortDate(key.expiresAt)}`
                        : "never expires"}
                    </p>
                    <p className="text-zinc-500">
                      {apiKeyScopeLabel(
                        key,
                        (id) => projectName.get(id),
                        (id) => agentName.get(id),
                      )}
                    </p>
                  </div>
                  <ActionButton
                    action={revokeApiKeyAction.bind(
                      null,
                      organizationId,
                      serviceAccountId,
                      key.id,
                    )}
                    label={expired ? "Delete" : "Revoke"}
                    pendingLabel="Revoking…"
                    confirm={
                      expired
                        ? undefined
                        : `Revoke "${key.name}"? Whatever uses it stops working at once.`
                    }
                    danger
                  />
                </li>
              );
            })}
          </ul>
        )}
      </Panel>

      <Panel
        title="New API key"
        description={
          active
            ? "The key is shown once, right after it's made: Pistis keeps only a hash."
            : "A disabled service account gets no new keys, and its keys don't work. Enable it on Users & accounts first."
        }
      >
        {active ? (
          <div className="px-6 pb-6">
            <NewApiKeyForm
              action={createApiKeyAction.bind(
                null,
                organizationId,
                serviceAccountId,
              )}
              projects={projects
                .filter((p) => p.status === "active")
                .map(({ id, name }) => ({ id, name }))}
              agents={agents
                .filter((a) => a.status === "active")
                .map(({ id, name }) => ({ id, name }))}
            />
          </div>
        ) : null}
      </Panel>
    </div>
  );
}
