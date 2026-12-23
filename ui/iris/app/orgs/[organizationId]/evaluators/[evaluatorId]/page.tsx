import Link from "next/link";
import { Suspense } from "react";

import { ActionButton } from "@/app/components/action-forms";
import {
  modelChoices,
  versionStatusClasses,
  versionStatusLabel,
} from "@/lib/agents";
import type { EvaluatorVersion } from "@/lib/api";
import { getEvaluator, listEvaluatorVersions } from "@/lib/api/kriterion";
import { listActiveModels } from "@/lib/api/pylon";
import { requireOrganization } from "@/lib/auth/current";
import { evaluatorFieldsOf, percent } from "@/lib/evaluations";
import { formatTime } from "@/lib/tasks";

import {
  archiveEvaluatorAction,
  deprecateEvaluatorVersionAction,
  publishEvaluatorVersionAction,
} from "../actions";
import { EvaluatorVersionForm } from "../evaluator-forms";

type Props = PageProps<"/orgs/[organizationId]/evaluators/[evaluatorId]">;

/** An evaluator: its versions (rubric, model, threshold), publishing, deprecating, and the next version. */
export default function EvaluatorPage(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Evaluator {...props} />
    </Suspense>
  );
}

async function Evaluator({ params }: Props) {
  const { organizationId, evaluatorId } = await params;
  const base = `/orgs/${organizationId}/evaluators`;
  const { accessToken: token } = await requireOrganization(
    organizationId,
    `${base}/${evaluatorId}`,
  );
  const [evaluator, versions, models] = await Promise.all([
    getEvaluator(token, organizationId, evaluatorId),
    listEvaluatorVersions(token, organizationId, evaluatorId),
    listActiveModels(token),
  ]);
  const ref = { organizationId, evaluatorId };
  const [latest] = versions.items;
  const published = versions.items.find(
    (version) => version.status === "published",
  );
  const start = evaluatorFieldsOf(latest);
  const choices = modelChoices(models.items, start.model);
  const active = evaluator.status === "active";

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            <Link href={base} className="underline">
              Evaluators
            </Link>
          </p>
          <h1 className="text-2xl font-semibold">{evaluator.name}</h1>
          {evaluator.description ? (
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              {evaluator.description}
            </p>
          ) : null}
          <p className="mt-1 text-sm text-zinc-500">
            {!active
              ? "Archived: new judge checks can't name it; tasks that pinned a version keep it."
              : published
                ? `New judge checks pin version ${published.version}.`
                : "Nothing published yet: a judge check needs a published version."}
          </p>
          <p className="mt-1 text-sm text-zinc-500">
            In a criterion:{" "}
            <code className="text-xs">
              {`{"type": "judge", "evaluatorId": "${evaluator.id}"}`}
            </code>
          </p>
        </div>
        {active ? (
          <ActionButton
            action={archiveEvaluatorAction.bind(null, ref)}
            label="Archive"
            pendingLabel="Archiving…"
            confirmText={`Archive ${evaluator.name}? New judge checks can't name it any more.`}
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
                  open={version.id === (published ?? latest).id}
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
            {latest
              ? `New version, from version ${latest.version}`
              : "First version"}
          </h2>
          <EvaluatorVersionForm
            evaluator={ref}
            start={start}
            groups={choices.groups}
            unavailable={choices.unavailable}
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
  version: EvaluatorVersion;
  open: boolean;
  actions: boolean;
  ref_: { organizationId: string; evaluatorId: string; versionId: string };
}) {
  const { model } = version;
  const settings = [
    `${model.provider} / ${model.model}`,
    model.temperature === undefined ? null : `temperature ${model.temperature}`,
    model.maxTokens === undefined ? null : `${model.maxTokens} tokens`,
    `passes at ${percent(version.passThreshold)}`,
  ].filter(Boolean);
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
        <span className="text-zinc-500">{settings.join(" · ")}</span>
      </summary>
      <div className="space-y-3 border-t border-zinc-200 px-4 py-3 text-sm dark:border-zinc-800">
        <pre className="whitespace-pre-wrap rounded-md bg-zinc-100 p-3 text-sm dark:bg-zinc-900">
          {version.rubric}
        </pre>
        <p className="text-zinc-500">
          Written {formatTime(version.createdAt)}
          {version.publishedAt
            ? ` · published ${formatTime(version.publishedAt)}`
            : ""}
        </p>
        {actions && version.status === "draft" ? (
          <ActionButton
            action={publishEvaluatorVersionAction.bind(null, ref_)}
            label="Publish"
            pendingLabel="Publishing…"
            primary
          />
        ) : null}
        {actions && version.status === "published" ? (
          <ActionButton
            action={deprecateEvaluatorVersionAction.bind(null, ref_)}
            label="Deprecate"
            pendingLabel="Deprecating…"
            confirmText="Deprecate this version? New judge checks can't pin it; tasks that did keep it."
          />
        ) : null}
      </div>
    </details>
  );
}
