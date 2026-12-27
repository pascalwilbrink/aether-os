import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";

import { ApiError } from "@/lib/api/http";
import { listInstallations, listRepositories } from "@/lib/api/proxenos";
import { requireAdmin } from "@/lib/auth/current";
import { config } from "@/lib/config";
import {
  connectResult,
  coverageLabel,
  installationStatusLabel,
} from "@/lib/github";
import { orgPath } from "@/lib/pages";

import { ActionButton } from "../../../components/action-button";
import { Card, Loading, PageHeader, Section } from "../../../components/ui";
import { connectGitHubAction, syncInstallationAction } from "./actions";

type Props = PageProps<"/orgs/[organizationId]/integrations">;

/** The organization's connections to external systems: GitHub (Proxenos). */
export default function Integrations({ params, searchParams }: Props) {
  return (
    <>
      <PageHeader
        title="Integrations"
        description="The external systems the organization is connected to."
      />
      <Suspense fallback={<Loading />}>
        <Content params={params} searchParams={searchParams} />
      </Suspense>
    </>
  );
}

/** A list, or null when Proxenos can't give it (down, or no GitHub App set up). */
async function unlessDown<T>(list: Promise<T[]>): Promise<T[] | null> {
  try {
    return await list;
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof ApiError && error.status < 500) throw error;
    return null;
  }
}

const single = (value: string | string[] | undefined) =>
  Array.isArray(value) ? value[0] : value;

async function Content({ params, searchParams }: Props) {
  const { organizationId } = await params;
  const { github, reason } = await searchParams;
  const { accessToken } = await requireAdmin(
    organizationId,
    orgPath(organizationId, "/integrations"),
  );
  const [installations, repositories] = await Promise.all([
    unlessDown(listInstallations(accessToken, organizationId)),
    unlessDown(listRepositories(accessToken, organizationId)),
  ]);
  const result = connectResult(single(github), single(reason));
  const accounts = new Map(
    (installations ?? []).map(({ id, account }) => [id, account.login]),
  );

  return (
    <div className="space-y-8">
      {result ? (
        <p
          role={result.ok ? "status" : "alert"}
          className={`rounded-lg p-3 text-sm ${
            result.ok
              ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200"
              : "bg-red-50 text-red-800 dark:bg-red-950 dark:text-red-200"
          }`}
        >
          {result.message}
        </p>
      ) : null}

      <Section title="GitHub">
        <p className="max-w-3xl text-sm text-zinc-600 dark:text-zinc-400">
          Install the Aether-os GitHub App on the accounts and repositories
          agents may work in, then link repositories to projects on each
          project&apos;s page in{" "}
          <a
            href={`${config.irisUrl}/orgs/${organizationId}/projects`}
            className="underline"
          >
            Iris
          </a>
          . Agents never push to a default branch: their work arrives as pull
          requests from <code>aether/…</code> branches. Protecting your default
          branches on GitHub is still recommended.
        </p>
        {installations === null ? (
          <Unavailable />
        ) : installations.length === 0 ? (
          <Card>
            <p className="mb-4 text-sm text-zinc-500">
              GitHub isn&apos;t connected yet. Connecting takes you to GitHub to
              choose an account and its repositories; you need to be able to
              install apps on that account.
            </p>
            <Connect organizationId={organizationId} label="Connect GitHub" />
          </Card>
        ) : (
          <>
            <ul className="divide-y divide-zinc-200 rounded-lg border border-zinc-200 bg-white dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-900">
              {installations.map((installation) => (
                <li
                  key={installation.id}
                  className="flex flex-wrap items-center justify-between gap-4 px-4 py-3"
                >
                  <div>
                    <span className="font-medium">
                      {installation.account.login}
                    </span>{" "}
                    <span className="text-sm text-zinc-500">
                      (
                      {installation.account.type === "User"
                        ? "user"
                        : "organization"}
                      , {coverageLabel(installation)})
                    </span>
                    <span
                      className={`block text-sm ${
                        installation.status === "active"
                          ? "text-zinc-500"
                          : "text-amber-700 dark:text-amber-300"
                      }`}
                    >
                      {installationStatusLabel(installation.status)}
                    </span>
                  </div>
                  {installation.status === "deleted" ? null : (
                    <ActionButton
                      action={syncInstallationAction.bind(
                        null,
                        organizationId,
                        installation.id,
                      )}
                      label="Sync with GitHub"
                      pendingLabel="Syncing…"
                    />
                  )}
                </li>
              ))}
            </ul>
            <Connect
              organizationId={organizationId}
              label="Connect another account"
            />
          </>
        )}
      </Section>

      {installations !== null && installations.length > 0 ? (
        <Section
          title={`Repositories${repositories ? ` (${repositories.length})` : ""}`}
        >
          {repositories === null ? (
            <Unavailable />
          ) : repositories.length === 0 ? (
            <p className="text-sm text-zinc-500">
              No repositories yet. Add some to the app&apos;s installation on
              GitHub, then sync.
            </p>
          ) : (
            <ul className="divide-y divide-zinc-200 rounded-lg border border-zinc-200 bg-white dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-900">
              {repositories.map((repository) => (
                <li
                  key={repository.id}
                  className="flex flex-wrap items-center justify-between gap-4 px-4 py-3"
                >
                  <span>
                    <span className="font-medium">{repository.fullName}</span>
                    {repository.private ? (
                      <span className="ml-2 text-xs text-zinc-500">
                        private
                      </span>
                    ) : null}
                  </span>
                  <span className="text-sm text-zinc-500">
                    <span className="font-mono text-xs">
                      {repository.defaultBranch}
                    </span>
                    {" · "}
                    {accounts.get(repository.installationId) ?? "—"}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Section>
      ) : null}
    </div>
  );
}

const Connect = ({
  organizationId,
  label,
}: {
  organizationId: string;
  label: string;
}) => (
  <ActionButton
    action={connectGitHubAction.bind(null, organizationId)}
    label={label}
    pendingLabel="Opening GitHub…"
  />
);

const Unavailable = () => (
  <p className="text-sm text-amber-700 dark:text-amber-300">
    GitHub connections can&apos;t be shown right now (Proxenos isn&apos;t
    answering, or no GitHub App is set up yet).
  </p>
);
