import Link from "next/link";
import { Suspense } from "react";

import { DataTable, NameCell, None } from "@aether-os/harmonia";
import { BudgetForm, BudgetMeter } from "@/app/components/budget";
import { listAgents } from "@/lib/api/agora";
import {
  getAgentBudget,
  getOrganizationBudget,
  getProjectBudget,
} from "@/lib/api/pylon";
import { getOrganization, listProjects } from "@/lib/api/polis";
import { requireOrganization } from "@/lib/auth/current";
import { budgetSummary, type Budget } from "@/lib/budgets";

import { setOrganizationBudgetAction } from "./actions";

type Props = PageProps<"/orgs/[organizationId]/budget">;

/** What the organization's model calls cost this month, its limit, and each project's and agent's. */
export default function BudgetPage(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Budgets {...props} />
    </Suspense>
  );
}

async function Budgets({ params }: Props) {
  const { organizationId } = await params;
  const session = await requireOrganization(
    organizationId,
    `/orgs/${organizationId}/budget`,
  );
  const token = session.accessToken;
  const [organization, budget, projects, agents] = await Promise.all([
    getOrganization(token, organizationId),
    getOrganizationBudget(token, organizationId),
    listProjects(token, organizationId),
    listAgents(token, organizationId),
  ]);
  const [projectBudgets, agentBudgets] = await Promise.all([
    Promise.all(
      projects.items.map(async (project) => ({
        project,
        budget: await getProjectBudget(token, organizationId, project.id),
      })),
    ),
    Promise.all(
      agents.items
        .filter((agent) => agent.status === "active")
        .map(async (agent) => ({
          agent,
          budget: await getAgentBudget(token, organizationId, agent.id),
        })),
    ),
  ]);

  return (
    <div className="space-y-10">
      <div>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          <Link href={`/orgs/${organizationId}`} className="underline">
            {organization.name}
          </Link>
        </p>
        <h1 className="text-3xl font-bold tracking-tight">Budget</h1>
        <p className="mt-1 max-w-2xl text-sm text-zinc-600 dark:text-zinc-400">
          What agents&apos; model calls cost, at the prices in force when they
          were made. The organization, each project and each agent can have a
          monthly limit (calendar months, UTC); a task tree can have one of its
          own. When a limit is used up, the tasks that count against it pause,
          and resume when it&apos;s raised or the next month starts.
        </p>
      </div>

      <section className="space-y-3">
        <h2 className="font-medium">The organization</h2>
        <BudgetMeter budget={budget} />
        <BudgetForm
          budget={budget}
          action={setOrganizationBudgetAction.bind(null, organizationId)}
        />
      </section>

      <section className="space-y-3">
        <h2 className="font-medium">Projects</h2>
        {projectBudgets.length === 0 ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            No projects you can see yet.
          </p>
        ) : (
          <SpendTable
            label="Project"
            rows={projectBudgets.map(({ project, budget: projectBudget }) => ({
              id: project.id,
              name: project.name,
              href: `/orgs/${organizationId}/projects/${project.id}/settings#budget`,
              budget: projectBudget,
            }))}
          />
        )}
        <p className="text-xs text-zinc-500">
          A project&apos;s limit is set on its page.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="font-medium">Agents</h2>
        {agentBudgets.length === 0 ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            No agents yet.
          </p>
        ) : (
          <SpendTable
            label="Agent"
            rows={agentBudgets.map(({ agent, budget: agentBudget }) => ({
              id: agent.id,
              name: agent.name,
              href: `/orgs/${organizationId}/agents/${agent.id}#budget`,
              budget: agentBudget,
            }))}
          />
        )}
        <p className="text-xs text-zinc-500">
          An agent&apos;s calls in every project count against its limit, set on
          its page.
        </p>
      </section>
    </div>
  );
}

/** What each project or agent spent this month, against its limit. */
function SpendTable({
  label,
  rows,
}: {
  label: string;
  rows: { id: string; name: string; href: string; budget: Budget }[];
}) {
  return (
    <DataTable
      rows={rows}
      rowKey={({ id }) => id}
      empty="None yet."
      columns={[
        {
          key: "name",
          label,
          cell: ({ name, href }) => <NameCell name={name} href={href} />,
        },
        {
          key: "spent",
          label: "Spent this month",
          cell: ({ budget }) => {
            const { spent, percent, tone } = budgetSummary(budget);
            return (
              <>
                {spent}
                {percent === null ? null : (
                  <span
                    className={
                      tone === "exceeded"
                        ? "ml-2 text-red-700 dark:text-red-300"
                        : tone === "warning"
                          ? "ml-2 text-amber-700 dark:text-amber-300"
                          : "ml-2 text-zinc-500"
                    }
                  >
                    {percent}%
                  </span>
                )}
              </>
            );
          },
        },
        {
          key: "limit",
          label: "Limit",
          cell: ({ budget }) => budgetSummary(budget).limit ?? <None />,
        },
      ]}
    />
  );
}
