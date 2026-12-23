import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";

import { ActionButton } from "@/app/components/action-forms";
import { versionStatusClasses, versionStatusLabel } from "@/lib/agents";
import type { PolicySetVersion } from "@/lib/api";
import { getProject } from "@/lib/api/polis";
import { getPolicySet, listPolicySetVersions } from "@/lib/api/themis";
import { requireOrganization } from "@/lib/auth/current";
import { policyFieldsOf, scopeLabel } from "@/lib/policies";
import { formatTime } from "@/lib/tasks";

import { archivePolicySetAction } from "../actions";
import { PolicyVersionActions, PolicyVersionForm } from "../policy-forms";

type Props = PageProps<"/orgs/[organizationId]/policies/[policySetId]">;

/** A policy set: its versions (modules, params), checking, publishing, deprecating, and the next version. */
export default function PolicySetPage(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <PolicySet {...props} />
    </Suspense>
  );
}

async function PolicySet({ params }: Props) {
  const { organizationId, policySetId } = await params;
  const base = `/orgs/${organizationId}/policies`;
  const { accessToken: token } = await requireOrganization(
    organizationId,
    `${base}/${policySetId}`,
  );
  const [set, versions] = await Promise.all([
    getPolicySet(token, organizationId, policySetId),
    listPolicySetVersions(token, organizationId, policySetId),
  ]);
  const project = set.projectId
    ? await getProject(token, organizationId, set.projectId).catch(
        (error: unknown) => {
          unstable_rethrow(error);
          return null;
        },
      )
    : null;
  const ref = { organizationId, policySetId };
  const [latest] = versions.items;
  const published = versions.items.find(
    (version) => version.status === "published",
  );
  const open = published ?? latest;
  // A draft is changed in place; otherwise the next version starts from the latest.
  const draft = latest?.status === "draft" ? latest : undefined;
  const active = set.status === "active";

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            <Link
              href={set.projectId ? `${base}?project=${set.projectId}` : base}
              className="underline"
            >
              Policies
            </Link>
          </p>
          <h1 className="text-2xl font-semibold">{set.name}</h1>
          {set.description ? (
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              {set.description}
            </p>
          ) : null}
          <p className="mt-1 text-sm text-zinc-500">
            {scopeLabel(set.scope)} set
            {set.scope === "project"
              ? ` of ${project?.name ?? "a project"}`
              : null}
            :{" "}
            {set.scope === "agent"
              ? "applies to the agent versions that pin one of its versions (chosen on an agent's version form)."
              : set.scope === "project"
                ? "its published version checks every run in the project."
                : "its published version checks every run in the organization."}
          </p>
          <p className="mt-1 text-sm text-zinc-500">
            {!active
              ? "Archived: no new versions; agent versions that pin one keep it."
              : published
                ? `Version ${published.version} is published.`
                : "Nothing published yet: write a version, check it and publish it."}
          </p>
        </div>
        {active ? (
          <ActionButton
            action={archivePolicySetAction.bind(null, ref)}
            label="Archive"
            pendingLabel="Archiving…"
            confirmText={`Archive ${set.name}? Its published version stops applying; agent versions that pin a version keep it.`}
          />
        ) : null}
      </div>

      <section className="space-y-3">
        <h2 className="font-medium">Versions</h2>
        {versions.items.length === 0 ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            No versions yet.
          </p>
        ) : (
          <ul className="space-y-2">
            {versions.items.map((version) => (
              <li key={version.id}>
                <VersionDetails
                  version={version}
                  open={version.id === open?.id && version.id !== draft?.id}
                  actions={active}
                  ref_={{ ...ref, versionId: version.id }}
                />
              </li>
            ))}
          </ul>
        )}
      </section>

      {active ? (
        <section className="space-y-3">
          <h2 className="font-medium">
            {draft
              ? `Draft version ${draft.version}`
              : latest
                ? `New version, from version ${latest.version}`
                : "First version"}
          </h2>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Saving runs OPA&apos;s checks (compiling with the base policies, the
            set&apos;s tests, and each decision once against an empty input) and
            shows what they find; only a version that passes can be published.
          </p>
          <PolicyVersionForm
            policySet={ref}
            versionId={draft?.id}
            start={policyFieldsOf(draft ?? latest)}
            submitLabel={draft ? "Save the draft" : "Save as a draft"}
          />
        </section>
      ) : null}
    </div>
  );
}

function VersionDetails({
  version,
  open,
  actions,
  ref_,
}: {
  version: PolicySetVersion;
  open: boolean;
  actions: boolean;
  ref_: { organizationId: string; policySetId: string; versionId: string };
}) {
  const params = JSON.stringify(version.params, null, 2);
  return (
    <details
      open={open}
      className="rounded-md border border-zinc-200 dark:border-zinc-800"
    >
      <summary className="flex cursor-pointer flex-wrap items-center gap-2 px-4 py-2 text-sm">
        <span className="font-medium">Version {version.version}</span>
        <span
          className={`rounded px-1.5 py-0.5 text-xs ${versionStatusClasses(version.status)}`}
        >
          {versionStatusLabel(version.status)}
        </span>
        <span className="text-zinc-500">
          {version.modules.length} module
          {version.modules.length === 1 ? "" : "s"} ·{" "}
          {version.publishedAt
            ? `published ${formatTime(version.publishedAt)}`
            : `written ${formatTime(version.createdAt)}`}
        </span>
      </summary>
      <div className="space-y-3 border-t border-zinc-200 px-4 py-3 text-sm dark:border-zinc-800">
        {version.modules.map((module) => (
          <div key={module.path} className="space-y-1">
            <p className="font-mono text-xs text-zinc-500">{module.path}</p>
            <pre className="overflow-x-auto rounded-md bg-zinc-100 p-3 text-xs dark:bg-zinc-900">
              {module.content}
            </pre>
          </div>
        ))}
        {params !== "{}" ? (
          <div className="space-y-1">
            <p className="text-xs text-zinc-500">Params</p>
            <pre className="overflow-x-auto rounded-md bg-zinc-100 p-3 text-xs dark:bg-zinc-900">
              {params}
            </pre>
          </div>
        ) : null}
        {actions ? (
          <PolicyVersionActions version={ref_} status={version.status} />
        ) : null}
      </div>
    </details>
  );
}
