import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";

import { ActionButton } from "@/app/components/action-forms";
import { BudgetForm, BudgetMeter } from "@/app/components/budget";
import { ModelKeyForm } from "@/app/components/model-key-form";
import type { AgentVersion } from "@/lib/api";
import {
  canPublish,
  isRoutine,
  versionStatusClasses,
  versionStatusLabel,
} from "@/lib/agents";
import { getAgent, listAgentVersions, listSkills } from "@/lib/api/agora";
import {
  getRoutineCredential,
  listToolServers,
  type RoutineCredential,
} from "@/lib/api/hephaestus";
import {
  getAgentBudget,
  listActiveModels,
  listModelKeys,
  listOllamaModels,
} from "@/lib/api/pylon";
import { getOrganization, listProjects } from "@/lib/api/polis";
import { listPolicySets } from "@/lib/api/themis";
import { requireOrganization } from "@/lib/auth/current";
import {
  isSelfHosted,
  keyInUse,
  providerName,
  type ModelKey,
} from "@/lib/model-keys";
import { pinChoices } from "@/lib/policies";
import { config } from "@/lib/config";
import { formatTime } from "@/lib/tasks";

import { ArchiveButton, PublishButton, VersionForm } from "../agent-forms";
import {
  deleteRoutineTokenAction,
  setRoutineTokenAction,
  setTrialAction,
} from "../actions";
import {
  deleteAgentModelKeyAction,
  setAgentBudgetAction,
  setAgentModelKeyAction,
} from "./model-actions";

type Props = PageProps<"/orgs/[organizationId]/agents/[agentId]">;

/** An agent: its versions (newest first), publishing them, and writing the next one. */
export default function AgentPage(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <AgentDetails {...props} />
    </Suspense>
  );
}

async function AgentDetails({ params }: Props) {
  const { organizationId, agentId } = await params;
  const session = await requireOrganization(
    organizationId,
    `/orgs/${organizationId}/agents/${agentId}`,
  );
  const token = session.accessToken;
  const [
    organization,
    agent,
    versions,
    models,
    organizationKeys,
    agentKeys,
    budget,
    toolServers,
    skills,
    policySets,
    projects,
  ] = await Promise.all([
    getOrganization(token, organizationId),
    getAgent(token, organizationId, agentId),
    listAgentVersions(token, organizationId, agentId),
    listActiveModels(token),
    listModelKeys(token, organizationId),
    listModelKeys(token, organizationId, agentId),
    getAgentBudget(token, organizationId, agentId),
    listToolServers(token, organizationId),
    listSkills(token, organizationId),
    listPolicySets(token, organizationId).catch((error: unknown) => {
      unstable_rethrow(error);
      return null;
    }),
    // Where a draft on trial can be evaluated (each project's Evaluations page).
    listProjects(token, organizationId).catch((error: unknown) => {
      unstable_rethrow(error);
      return null;
    }),
  ]);
  const activeProjects = (projects?.items ?? []).filter(
    (project) => project.status === "active",
  );
  const ref = { organizationId, agentId };
  const [latest] = versions.items;
  // The organization's Ollama server's models, to choose from (none when it
  // has no server, or the server doesn't answer).
  const ollamaModels = organizationKeys.items.some(
    (key) => key.provider === "ollama",
  )
    ? await listOllamaModels(token, organizationId)
        .then((list) => list.items.map((model) => model.name))
        .catch((error: unknown) => {
          unstable_rethrow(error);
          return [];
        })
    : [];
  // What its next version may pin (Themis); the form keeps the current pin
  // when Themis doesn't answer.
  const pinNames = new Map(
    (policySets?.items ?? []).flatMap((set) =>
      set.publishedVersionId
        ? [[set.publishedVersionId, set.name] as const]
        : [],
    ),
  );
  const pins = policySets
    ? pinChoices(policySets.items, latest?.policySetVersionId)
    : null;
  const published = versions.items.find(
    (version) => version.status === "published",
  );
  const current = published ?? latest;

  return (
    <div className="space-y-10">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            <Link href={`/orgs/${organizationId}`} className="underline">
              {organization.name}
            </Link>
          </p>
          <h1 className="text-2xl font-semibold">
            {agent.name}{" "}
            {agent.status === "archived" ? (
              <span className="align-middle text-sm font-normal text-zinc-500">
                (archived)
              </span>
            ) : null}
          </h1>
          {agent.description ? (
            <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
              {agent.description}
            </p>
          ) : null}
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            {published
              ? `New tasks run version ${published.version}.`
              : "No published version: tasks can't use this agent yet."}
          </p>
          <p className="mt-1 text-sm">
            <Link
              href={`/orgs/${organizationId}/agents/${agentId}/outcomes`}
              className="underline"
            >
              Outcomes
            </Link>
            : whether its versions are getting better
          </p>
        </div>
        {agent.status === "active" ? <ArchiveButton agent={ref} /> : null}
      </div>

      <section className="space-y-3">
        <h2 className="font-medium">Versions</h2>
        {versions.items.length === 0 ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            No versions yet: write the first one below.
          </p>
        ) : (
          <ul className="space-y-2">
            {versions.items.map((version) => (
              <li key={version.id}>
                <VersionDetails
                  version={version}
                  open={version.id === (published ?? latest).id}
                  publish={agent.status === "active" && canPublish(version)}
                  agent={ref}
                  projects={activeProjects}
                  pinName={pinNames.get(version.policySetVersionId ?? "")}
                />
              </li>
            ))}
          </ul>
        )}
      </section>

      {current?.runtime.routine ? (
        <RoutineSection
          agent={ref}
          routineId={current.runtime.routine.routineId}
          mine={current.runtime.routine.ownerUserId === session.sub}
          token={token}
        />
      ) : null}

      {latest && !isRoutine(current) ? (
        <ModelKeySection
          organizationId={organizationId}
          agentId={agentId}
          provider={(published ?? latest).model.provider}
          organizationKeys={organizationKeys.items}
          agentKeys={agentKeys.items}
        />
      ) : null}

      <section id="budget" className="space-y-3">
        <div>
          <h2 className="font-medium">Budget</h2>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            What this agent&apos;s model calls cost this month, in every
            project. When its limit is used up, its tasks pause until it&apos;s
            raised or the next month starts. Owners and admins set it.
          </p>
        </div>
        <BudgetMeter budget={budget} />
        {agent.status === "active" ? (
          <BudgetForm
            budget={budget}
            action={setAgentBudgetAction.bind(null, ref)}
          />
        ) : null}
      </section>

      {agent.status === "active" ? (
        <section className="space-y-3">
          <h2 className="font-medium">
            {latest
              ? `New version, from version ${latest.version}`
              : "First version"}
          </h2>
          {/* After a save, React resets the form to its defaults: the new latest version. */}
          <VersionForm
            agent={ref}
            from={latest}
            models={models.items}
            toolServers={toolServers.items}
            skills={skills.items}
            ollamaModels={ollamaModels}
            pins={pins}
          />
        </section>
      ) : null}
    </div>
  );
}

function VersionDetails({
  version,
  open,
  publish,
  agent,
  projects,
  pinName,
}: {
  version: AgentVersion;
  open: boolean;
  publish: boolean;
  agent: { organizationId: string; agentId: string };
  /** Projects whose Evaluations pages can run a draft on trial. */
  projects: { id: string; name: string }[];
  /** The pinned version's set, when it's still its set's published one. */
  pinName?: string;
}) {
  const { model, runtime } = version;
  const settings = runtime.routine
    ? [`Claude Code routine ${runtime.routine.routineId}`]
    : [
        `${model.provider} / ${model.model}`,
        model.temperature === undefined
          ? null
          : `temperature ${model.temperature}`,
        model.maxTokens === undefined ? null : `max ${model.maxTokens} tokens`,
        runtime.executionMode,
        runtime.sandboxRequired ? "sandbox" : "no sandbox",
      ].filter(Boolean);
  return (
    <details
      open={open}
      className="rounded-lg border border-zinc-200 dark:border-zinc-800"
    >
      <summary className="flex cursor-pointer flex-wrap items-center gap-3 px-4 py-2 text-sm">
        <span className="font-medium">Version {version.version}</span>
        <span
          className={`rounded-full px-2 py-0.5 text-xs font-medium ${versionStatusClasses(version.status)}`}
        >
          {versionStatusLabel(version.status)}
        </span>
        <span className="text-zinc-500">{settings.join(" · ")}</span>
      </summary>
      <div className="space-y-3 border-t border-zinc-200 px-4 py-3 text-sm dark:border-zinc-800">
        <pre className="whitespace-pre-wrap rounded-md bg-zinc-100 p-3 text-sm dark:bg-zinc-900">
          {version.instructions}
        </pre>
        <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
          <Fact label="Capabilities">
            {version.capabilities.join(", ") || "none"}
          </Fact>
          <Fact label="Tools">
            {version.tools
              .filter((tool) => tool.enabled)
              .map((tool) =>
                tool.tools
                  ? `${tool.name} (${tool.tools.join(", ")})`
                  : tool.name,
              )
              .join(", ") || "none"}
          </Fact>
          <Fact label="Skills">
            {version.skills
              .filter((skill) => skill.enabled)
              .map((skill) => `${skill.name} v${skill.version}`)
              .join(", ") || "none"}
          </Fact>
          <Fact label="Policy set">
            {version.policySetVersionId ? (
              <Link
                href={`/orgs/${agent.organizationId}/policies`}
                className="underline"
              >
                {pinName ?? "a pinned version"}
              </Link>
            ) : (
              "none"
            )}
          </Fact>
          <Fact label="Created">{formatTime(version.createdAt)}</Fact>
          <Fact label="Published">
            {version.publishedAt ? formatTime(version.publishedAt) : "never"}
          </Fact>
        </dl>
        {publish ? (
          <div className="flex flex-wrap items-start gap-2">
            <PublishButton version={{ ...agent, versionId: version.id }} />
            {isRoutine(version) ? null : (
              <ActionButton
                action={setTrialAction.bind(null, {
                  ...agent,
                  versionId: version.id,
                  open: version.trial?.status !== "open",
                })}
                label={
                  version.trial?.status === "open"
                    ? "Close trial"
                    : "Evaluate this draft"
                }
                pendingLabel={
                  version.trial?.status === "open" ? "Closing…" : "Opening…"
                }
              />
            )}
          </div>
        ) : null}
        {publish && version.trial?.status === "open" ? (
          <TrialNote
            organizationId={agent.organizationId}
            agentId={agent.agentId}
            versionId={version.id}
            openedAt={version.trial.openedAt}
            projects={projects}
          />
        ) : null}
      </div>
    </details>
  );
}

function Fact({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex gap-2">
      <dt className="text-zinc-500">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** Which key the agent's model calls use, and its own key for that provider. */
function ModelKeySection({
  organizationId,
  agentId,
  provider,
  organizationKeys,
  agentKeys,
}: {
  organizationId: string;
  agentId: string;
  provider: string;
  organizationKeys: ModelKey[];
  agentKeys: ModelKey[];
}) {
  const name = providerName(provider);
  const inUse = keyInUse(provider, organizationKeys, agentKeys);
  const ref = { organizationId, provider, agentId };
  return (
    <section className="space-y-3">
      <div>
        <h2 className="font-medium">Model key</h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          {inUse.source === "agent" ? (
            <>
              Calls {name} with its own{" "}
              {inUse.baseUrl ? (
                <>
                  server <span className="font-mono">{inUse.baseUrl}</span>
                </>
              ) : (
                <>
                  key <span className="font-mono">{inUse.hint}</span>
                </>
              )}
              , instead of the organization&apos;s.
            </>
          ) : inUse.source === "organization" ? (
            <>
              Calls {name} with the{" "}
              <a
                href={`${config.atlasUrl}/orgs/${organizationId}/models#providers`}
                className="underline"
              >
                organization&apos;s {inUse.baseUrl ? "server" : "key"}
              </a>{" "}
              <span className="font-mono">{inUse.baseUrl ?? inUse.hint}</span>.{" "}
              {inUse.baseUrl
                ? "Give it its own to use another server."
                : `Give it its own to bill a separate ${name} account.`}
            </>
          ) : (
            <span className="text-amber-700 dark:text-amber-300">
              No {name} key: its tasks can&apos;t call the model. Set the{" "}
              <a
                href={`${config.atlasUrl}/orgs/${organizationId}/models#providers`}
                className="underline"
              >
                organization&apos;s
              </a>
              , or one for this agent below.
            </span>
          )}
        </p>
      </div>
      <ModelKeyForm
        action={setAgentModelKeyAction.bind(null, ref)}
        label={
          isSelfHosted(provider)
            ? `This agent's ${name} API key (optional)`
            : `This agent's ${name} API key`
        }
        replacing={inUse.source === "agent"}
        baseUrl={
          isSelfHosted(provider)
            ? inUse.source === "agent"
              ? (inUse.baseUrl ?? "")
              : ""
            : undefined
        }
      />
      {inUse.source === "agent" ? (
        <ActionButton
          action={deleteAgentModelKeyAction.bind(null, ref)}
          label="Use the organization's key"
          pendingLabel="Removing…"
          confirmText={`Remove this agent's own ${name} key? It uses the organization's again.`}
        />
      ) : null}
    </section>
  );
}

/** The routine's own prompt, which the person writes once in claude.ai (`docs/routines.md`). */
const ROUTINE_PROMPT = `You run tasks from my Aether-os. The routine-fire-payload is the task: do it in the named repository, commit to the named branch and push. When you're done, report as the payload says (the callback, or .aether/result.json as the last commit). Never push to another branch.`;

/**
 * A routine version's routine: for its owner, their token (stored in
 * Hephaestus, write-only) and the prompt to give the routine; for anyone
 * else, whose it is.
 */
async function RoutineSection({
  agent,
  routineId,
  mine,
  token,
}: {
  agent: { organizationId: string; agentId: string };
  routineId: string;
  mine: boolean;
  token: string;
}) {
  if (!mine) {
    return (
      <section className="space-y-2">
        <h2 className="font-medium">Claude Code routine</h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          This agent runs on another person&apos;s routine (
          <span className="font-mono">{routineId}</span>), on their Claude
          subscription: only work they start can use it.
        </p>
      </section>
    );
  }
  const credential: RoutineCredential | null = await getRoutineCredential(
    token,
    agent.organizationId,
    routineId,
  ).catch((error: unknown) => {
    unstable_rethrow(error);
    return null;
  });
  const ref = { ...agent, routineId };
  return (
    <section className="space-y-3">
      <div>
        <h2 className="font-medium">Claude Code routine</h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Its tasks start your routine{" "}
          <span className="font-mono">{routineId}</span> in claude.ai, on your
          Claude subscription (its usage, not Aether-os&apos;s budgets). Only
          work you start can use it. Each task&apos;s session is linked in its
          activity.
        </p>
      </div>
      <p className="text-sm">
        {credential === null ? (
          <span className="text-amber-700 dark:text-amber-300">
            Hephaestus didn&apos;t say whether your token is stored: try again
            in a moment.
          </span>
        ) : credential.configured ? (
          <>
            Your token <span className="font-mono">{credential.hint}</span> is
            stored
            {credential.updatedAt
              ? ` (since ${formatTime(credential.updatedAt)})`
              : ""}
            .
          </>
        ) : (
          <span className="text-amber-700 dark:text-amber-300">
            No token yet: its tasks fail until you store the routine&apos;s
            token (claude.ai, the routine&apos;s API trigger, Generate token).
          </span>
        )}
      </p>
      <ModelKeyForm
        action={setRoutineTokenAction.bind(null, ref)}
        label="The routine's token"
        replacing={credential?.configured ?? false}
      />
      {credential?.configured ? (
        <ActionButton
          action={deleteRoutineTokenAction.bind(null, ref)}
          label="Remove the token"
          pendingLabel="Removing…"
          confirmText="Remove your routine's token? This agent's tasks fail until you store one again."
        />
      ) : null}
      <div className="space-y-1 text-sm">
        <p>
          The routine&apos;s own prompt (write it once in claude.ai; each task
          arrives as its payload):
        </p>
        <pre className="whitespace-pre-wrap rounded-md bg-zinc-100 p-3 text-sm dark:bg-zinc-900">
          {ROUTINE_PROMPT}
        </pre>
        <p className="text-zinc-600 dark:text-zinc-400">
          Give the routine the repositories its tasks work in. When Hephaestus
          can be reached from the internet (its callback URL), allow its host in
          the routine&apos;s environment; otherwise the routine reports through{" "}
          <span className="font-mono">.aether/result.json</span> on the
          task&apos;s branch.
        </p>
      </div>
    </section>
  );
}

/** A draft on trial: where to evaluate it (docs/skill-evolution.md, Trial versions). */
function TrialNote({
  organizationId,
  agentId,
  versionId,
  openedAt,
  projects,
}: {
  organizationId: string;
  agentId: string;
  versionId: string;
  openedAt: string;
  projects: { id: string; name: string }[];
}) {
  const query = `?agentVersion=${encodeURIComponent(`${agentId}@${versionId}`)}`;
  return (
    <div className="rounded-md bg-zinc-100 p-3 text-sm dark:bg-zinc-900">
      <p>
        On trial since {formatTime(openedAt)}: Kriterion&apos;s evaluations can
        run this draft, nothing else does. Compare it with the published version
        on a suite before publishing it.
      </p>
      {projects.length > 0 ? (
        <p className="mt-1 flex flex-wrap gap-x-3">
          <span className="text-zinc-500">Evaluate it in</span>
          {projects.map((project) => (
            <Link
              key={project.id}
              href={`/orgs/${organizationId}/projects/${project.id}/evaluations${query}`}
              className="underline"
            >
              {project.name}
            </Link>
          ))}
        </p>
      ) : null}
    </div>
  );
}
