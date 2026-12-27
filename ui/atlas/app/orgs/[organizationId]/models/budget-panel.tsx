import { unstable_rethrow } from "next/navigation";

import { listAgents } from "@/lib/api/agora";
import {
  getAgentBudget,
  getOrganizationBudget,
  getProjectBudget,
  type Budget,
} from "@/lib/api/pylon";
import { listProjects } from "@/lib/api/polis";
import {
  budgetSummary,
  limitField,
  spendRows,
  type BudgetTone,
} from "@/lib/budgets";
import { config } from "@/lib/config";

import { Empty, Panel } from "../../../components/detail";
import {
  Cell,
  OutLink,
  Table,
  Unavailable,
} from "../../../components/oversight";
import { setOrganizationBudgetAction } from "./actions";
import { BudgetForm } from "./forms";

const BAR: Record<BudgetTone, string> = {
  none: "bg-zinc-400",
  ok: "bg-emerald-500",
  warning: "bg-amber-500",
  exceeded: "bg-red-600",
};

const TONE_TEXT: Record<BudgetTone, string> = {
  none: "text-zinc-500",
  ok: "text-zinc-500",
  warning: "text-amber-700 dark:text-amber-400",
  exceeded: "text-red-700 dark:text-red-400",
};

interface SpendRow {
  id: string;
  name: string;
  href: string;
  budget: Budget;
}

/** Each project's or active agent's budget, or null when Polis, Agora or Pylon doesn't answer. */
async function spendOf<T>(
  load: () => Promise<T[]>,
  row: (item: T) => Promise<SpendRow>,
): Promise<SpendRow[] | null> {
  try {
    return spendRows(await Promise.all((await load()).map(row)));
  } catch (error) {
    unstable_rethrow(error);
    return null;
  }
}

/**
 * The organization's monthly budget (Pylon), set here, and what each
 * project and active agent spent this month against its own limit (set on
 * their pages in Iris). When a limit is used up, the tasks counting against
 * it pause until it's raised or the next month starts.
 */
export async function BudgetPanel({
  token,
  organizationId,
}: {
  token: string;
  organizationId: string;
}) {
  const iris = `${config.irisUrl}/orgs/${organizationId}`;
  const [budget, projects, agents] = await Promise.all([
    getOrganizationBudget(token, organizationId),
    spendOf(
      async () =>
        (await listProjects(token, organizationId)).filter(
          (p) => p.status === "active",
        ),
      async (project) => ({
        id: project.id,
        name: project.name,
        href: `${iris}/projects/${project.id}/settings#budget`,
        budget: await getProjectBudget(token, organizationId, project.id),
      }),
    ),
    spendOf(
      async () =>
        (await listAgents(token, organizationId)).filter(
          (a) => a.status === "active",
        ),
      async (agent) => ({
        id: agent.id,
        name: agent.name,
        href: `${iris}/agents/${agent.id}#budget`,
        budget: await getAgentBudget(token, organizationId, agent.id),
      }),
    ),
  ]);
  const summary = budgetSummary(budget);

  return (
    <Panel
      title="Budget"
      description="What agents' model calls cost this month (calendar months, UTC), at the prices in force when they were made. When the organization's limit, a project's or an agent's is used up, the tasks counting against it pause, and resume when it's raised or the next month starts."
    >
      <div className="space-y-4 border-t border-zinc-200 px-6 py-5 dark:border-zinc-800">
        <div className="space-y-2">
          <p className="text-sm text-zinc-700 dark:text-zinc-300">
            <span className="text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
              {summary.spent}
            </span>{" "}
            spent this month
            {summary.percent === null ? (
              <span className="text-zinc-500"> · no limit</span>
            ) : (
              <>
                {" "}
                of <span className="font-medium">{summary.limit}</span>
                <span className={TONE_TEXT[summary.tone]}>
                  {" "}
                  ({summary.percent}%)
                </span>
              </>
            )}
          </p>
          {summary.percent === null ? null : (
            <div
              className="h-2 w-full max-w-md overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800"
              role="meter"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={summary.percent}
              aria-label="Budget used"
            >
              <div
                className={`h-full ${BAR[summary.tone]}`}
                style={{ width: `${summary.percent}%` }}
              />
            </div>
          )}
          {summary.tone === "exceeded" ? (
            <p className={`text-sm ${TONE_TEXT.exceeded}`}>
              Used up: every task in the organization pauses until it&apos;s
              raised.
            </p>
          ) : summary.tone === "warning" ? (
            <p className={`text-sm ${TONE_TEXT.warning}`}>
              Nearly used up (past {budget.thresholdPercent}%).
            </p>
          ) : null}
        </div>
        <BudgetForm
          action={setOrganizationBudgetAction.bind(null, organizationId)}
          limit={limitField(budget)}
        />
      </div>

      <SpendTable
        label="Project"
        rows={projects}
        empty="No active projects."
        unavailable="Polis or Pylon"
      />
      <SpendTable
        label="Agent"
        rows={agents}
        empty="No active agents."
        unavailable="Agora or Pylon"
      />
      <p className="border-t border-zinc-200 px-6 py-3 text-xs text-zinc-500 dark:border-zinc-800">
        A project&apos;s and an agent&apos;s limits are set on their pages in
        Iris. An agent&apos;s calls in every project count against its own.
      </p>
    </Panel>
  );
}

/** What each project or agent spent this month, against its limit; the most spent first. */
function SpendTable({
  label,
  rows,
  empty,
  unavailable,
}: {
  label: string;
  rows: SpendRow[] | null;
  empty: string;
  unavailable: string;
}) {
  if (rows === null) {
    return (
      <div className="border-t border-zinc-200 px-6 py-4 dark:border-zinc-800">
        <Unavailable>
          {unavailable} can&apos;t be reached right now, so each{" "}
          {label.toLowerCase()}&apos;s spend isn&apos;t shown.
        </Unavailable>
      </div>
    );
  }
  if (rows.length === 0) return <Empty>{empty}</Empty>;
  return (
    <Table headings={[label, "Spent this month", "Limit"]}>
      {rows.map(({ id, name, href, budget }) => {
        const summary = budgetSummary(budget);
        return (
          <tr key={id}>
            <Cell>
              <OutLink href={href}>{name}</OutLink>
            </Cell>
            <Cell>
              {summary.spent}
              {summary.percent === null ? null : (
                <span className={`ml-2 text-xs ${TONE_TEXT[summary.tone]}`}>
                  {summary.percent}%
                </span>
              )}
            </Cell>
            <Cell muted>{summary.limit}</Cell>
          </tr>
        );
      })}
    </Table>
  );
}
