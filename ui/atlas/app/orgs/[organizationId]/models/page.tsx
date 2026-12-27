import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";

import { KeyIcon } from "@aether-os/design";

import { listAgents, listAgentVersions } from "@/lib/api/agora";
import { listModelKeys, listModels, usageByModel } from "@/lib/api/pylon";
import { requireAdmin } from "@/lib/auth/current";
import { isSelfHosted } from "@/lib/model-keys";
import {
  modelRows,
  modelTotals,
  providerLabel,
  providerRows,
  usd,
  type ProviderRow,
} from "@/lib/models";
import { orgPath } from "@/lib/pages";
import { ActionButton } from "../../../components/action-button";
import { shortDate } from "../../../components/detail";

import { deleteModelKeyAction, setModelKeyAction } from "./actions";
import { BudgetPanel } from "./budget-panel";
import { KeyForm } from "./forms";
import { ModelsTable } from "./models-table";

type Props = PageProps<"/orgs/[organizationId]/models">;

/**
 * Pylon's model catalogue with prices, what the organization spent on each
 * model today and this month, and which agents use it (Agora); the
 * organization's budget (its monthly limit set here, each project's and
 * agent's spend); then the providers, with the organization's keys set,
 * replaced and removed here (an agent's own key stays on its page in Iris).
 */
export default function Models({ params }: Props) {
  return (
    <Suspense fallback={<Skeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

/** Each active agent's published model (Agora, optional: a call per published agent). */
async function agentModels(token: string, organizationId: string) {
  try {
    const agents = (await listAgents(token, organizationId)).filter(
      (agent) => agent.status === "active" && agent.latestVersionId,
    );
    return await Promise.all(
      agents.map(async (agent) => {
        const versions = await listAgentVersions(
          token,
          organizationId,
          agent.id,
        );
        const published = versions.find((v) => v.id === agent.latestVersionId);
        return published
          ? [{ agentId: agent.id, name: agent.name, ...published.model }]
          : [];
      }),
    ).then((lists) => lists.flat());
  } catch (error) {
    unstable_rethrow(error);
    return null;
  }
}

async function Content({ params }: Pick<Props, "params">) {
  const { organizationId } = await params;
  const { accessToken: token } = await requireAdmin(
    organizationId,
    orgPath(organizationId, "/models"),
  );
  const now = new Date();
  const today = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
  const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  // Pylon is this page's source: if it doesn't answer, the error page says so.
  const [models, keys, usageToday, usageMonth, agents] = await Promise.all([
    listModels(token),
    listModelKeys(token, organizationId),
    usageByModel(token, organizationId, today),
    usageByModel(token, organizationId, month),
    agentModels(token, organizationId),
  ]);

  const rows = modelRows(models, usageToday, usageMonth, agents ?? []);
  const providers = providerRows(keys, models);
  const totals = modelTotals(rows, providers);

  const stats = [
    { label: "Available models", value: String(totals.active) },
    {
      label: "Providers with your key",
      value: `${totals.ownKeys} of ${providers.length}`,
      title: "The others use the platform's key",
    },
    {
      label: "Cost today",
      value: usd(totals.costToday),
      title: "Since midnight UTC",
    },
    {
      label: "Cost this month",
      value: usd(totals.costMonth),
      title: "Since the 1st, UTC",
    },
  ];

  return (
    <div className="space-y-6">
      <nav
        aria-label="Breadcrumb"
        className="flex items-center gap-2 text-sm text-zinc-500"
      >
        <Link
          href={orgPath(organizationId)}
          className="hover:text-zinc-900 dark:hover:text-zinc-100"
        >
          Platform
        </Link>
        <span className="text-zinc-300 dark:text-zinc-700">/</span>
        <span className="text-zinc-900 dark:text-zinc-100">
          Models &amp; providers
        </span>
      </nav>

      <header className="flex flex-wrap items-end justify-between gap-6">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
            Models &amp; providers
          </h1>
          <p className="mt-2 text-zinc-500">
            Model availability, prices and usage metering from Pylon, the model
            gateway.
          </p>
        </div>
        <a
          href="#providers"
          className="inline-flex items-center gap-2 rounded-xl border border-zinc-300 bg-white px-5 py-3 font-medium text-zinc-900 hover:border-zinc-400 dark:border-zinc-700 dark:bg-transparent dark:text-zinc-100 dark:hover:border-zinc-500"
        >
          <KeyIcon width={16} height={16} />
          Provider keys
        </a>
      </header>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map((stat) => (
          <div
            key={stat.label}
            title={stat.title}
            className="rounded-2xl border border-zinc-200 bg-white px-6 py-5 dark:border-zinc-800 dark:bg-[#141418]"
          >
            <p className="text-sm text-zinc-500">{stat.label}</p>
            <p className="mt-2 text-3xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
              {stat.value}
            </p>
          </div>
        ))}
      </div>

      <ModelsTable
        rows={rows}
        agentsBase={orgPath(organizationId, "/agents")}
      />
      {agents === null ? (
        <p className="text-sm text-zinc-500">
          Agora can&apos;t be reached right now, so which agents use each model
          isn&apos;t shown.
        </p>
      ) : null}

      <Suspense
        fallback={
          <div className="h-64 animate-pulse rounded-2xl bg-zinc-200/70 dark:bg-zinc-800/50" />
        }
      >
        <BudgetPanel token={token} organizationId={organizationId} />
      </Suspense>

      <section id="providers" className="scroll-mt-6 space-y-3">
        <div>
          <h2 className="font-medium text-zinc-900 dark:text-zinc-100">
            Providers
          </h2>
          <p className="mt-1 text-sm text-zinc-500">
            Every model call goes through Pylon with a key: the agent&apos;s own
            (set on its page in Iris), else the organization&apos;s, else the
            platform&apos;s. Keys are stored in OpenBao and never shown again:
            only their last characters, to tell them apart.
          </p>
        </div>
        <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {providers.map((provider) => (
            <ProviderCard
              key={provider.provider}
              organizationId={organizationId}
              provider={provider}
            />
          ))}
        </ul>
      </section>
    </div>
  );
}

function ProviderCard({
  organizationId,
  provider,
}: {
  organizationId: string;
  provider: ProviderRow;
}) {
  const own = provider.key.kind === "organization" ? provider.key : null;
  const name = providerLabel(provider.provider);
  const selfHosted = isSelfHosted(provider.provider);
  return (
    <li className="flex flex-col gap-4 rounded-2xl border border-zinc-200 bg-white px-5 py-4 dark:border-zinc-800 dark:bg-[#141418]">
      <div>
        <div className="flex items-center justify-between gap-3">
          <p className="font-medium text-zinc-900 dark:text-zinc-100">
            {providerLabel(provider.provider)}
          </p>
          <KeyIcon
            width={16}
            height={16}
            className={
              own ? "text-emerald-500" : "text-zinc-400 dark:text-zinc-600"
            }
          />
        </div>
        <p className="mt-2 text-sm text-zinc-500">
          {own
            ? provider.provider === "ollama"
              ? `Server ${own.baseUrl ?? ""}`
              : `Your key ${own.hint ?? ""}`
            : provider.provider === "ollama"
              ? "No server set"
              : "The platform's key"}
        </p>
        <p className="mt-1 text-xs text-zinc-400 dark:text-zinc-500">
          {provider.provider === "ollama"
            ? "Any model the server has"
            : `${provider.models} available ${provider.models === 1 ? "model" : "models"}`}
          {own ? ` · set ${shortDate(own.updatedAt)}` : ""}
          {provider.agentKeys > 0
            ? ` · ${provider.agentKeys} agent ${provider.agentKeys === 1 ? "key" : "keys"}`
            : ""}
        </p>
      </div>
      <div className="mt-auto space-y-3 border-t border-zinc-200 pt-4 dark:border-zinc-800">
        <KeyForm
          action={setModelKeyAction.bind(
            null,
            organizationId,
            provider.provider,
          )}
          label={selfHosted ? `${name} API key (optional)` : `${name} API key`}
          replacing={own !== null}
          baseUrl={selfHosted ? (own?.baseUrl ?? "") : undefined}
        />
        {own ? (
          <ActionButton
            action={deleteModelKeyAction.bind(
              null,
              organizationId,
              provider.provider,
            )}
            label={selfHosted ? "Remove server" : "Remove key"}
            pendingLabel="Removing…"
            danger
            confirm={
              selfHosted
                ? `Remove the organization's ${name} server? Agents can't call its models until there's a new one.`
                : `Remove the organization's ${name} key? Agents without their own key then use the platform's, if there is one.`
            }
          />
        ) : null}
      </div>
    </li>
  );
}

function Skeleton() {
  const block = "animate-pulse rounded-2xl bg-zinc-200/70 dark:bg-zinc-800/50";
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading models">
      <div className={`h-20 w-96 ${block}`} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className={`h-28 ${block}`} />
        ))}
      </div>
      <div className={`h-12 ${block}`} />
      <div className={`h-96 ${block}`} />
    </div>
  );
}
