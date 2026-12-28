import { Suspense } from "react";

import { AlertIcon, PulseIcon, PuzzleIcon, ZapIcon } from "@aether-os/design";

import {
  getSkillEvolutionSettings,
  listAgents,
  listSkillCandidates,
  listSkillExtractions,
} from "@/lib/api/agora";
import { listTaskTemplates } from "@/lib/api/hephaestus";
import { listServiceAccounts } from "@/lib/api/pistis";
import { usageByTaskTree } from "@/lib/api/pylon";
import { dollars } from "@/lib/budgets";
import { listProjects } from "@/lib/api/polis";
import { requireAdmin } from "@/lib/auth/current";
import { config } from "@/lib/config";
import { orgPath, orNull } from "@/lib/pages";
import {
  curatorProblems,
  EXTRACTION_REASON_LABEL,
  EXTRACTION_STATUS_LABEL,
  extractionCosts,
  extractionsThisWeek,
  taskIdsToCost,
  type ExtractionCost,
} from "@/lib/skill-evolution";

import {
  DetailSkeleton,
  Empty,
  Panel,
  shortDate,
  StatTiles,
} from "../../../../components/detail";
import {
  Attention,
  Cell,
  OutLink,
  PageTop,
  Table,
  ToneChip,
  Unavailable,
} from "../../../../components/oversight";
import { saveSkillEvolutionAction } from "./actions";
import { SettingsForm } from "./settings-form";

type Props = PageProps<"/orgs/[organizationId]/capabilities/skill-evolution">;

/**
 * Skill evolution (../../docs/skill-evolution.md): its settings (the
 * learning project, the service account, the curator's template, the bar),
 * the candidates waiting for a decision and the curator's extractions this
 * week. Candidates are decided and extractions asked for in Iris.
 */
export default function SkillEvolutionPage({ params }: Props) {
  return (
    <Suspense fallback={<DetailSkeleton label="Loading skill evolution" />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<Props, "params">) {
  const { organizationId } = await params;
  const { accessToken: token } = await requireAdmin(
    organizationId,
    orgPath(organizationId, "/capabilities/skill-evolution"),
  );
  const [settings, projects, accounts, ready, belowBar, extractions, agents] =
    await Promise.all([
      orNull(getSkillEvolutionSettings(token, organizationId)),
      orNull(listProjects(token, organizationId)),
      orNull(listServiceAccounts(token, organizationId)),
      orNull(listSkillCandidates(token, organizationId, "ready")),
      orNull(listSkillCandidates(token, organizationId, "below_bar")),
      orNull(listSkillExtractions(token, organizationId)),
      orNull(listAgents(token, organizationId)),
    ]);
  const templates = settings?.projectId
    ? await orNull(listTaskTemplates(token, organizationId, settings.projectId))
    : null;
  // What the curator's tasks cost, from Pylon (without it, not shown).
  const shown = (extractions ?? []).slice(0, 25);
  const now = new Date();
  const taskIds = taskIdsToCost(extractions ?? [], shown.length, now);
  const usage =
    taskIds.length > 0
      ? await orNull(usageByTaskTree(token, organizationId, taskIds))
      : [];
  const costs = usage ? extractionCosts(extractions ?? [], usage, now) : null;
  const iris = `${config.irisUrl}/orgs/${organizationId}`;
  const agentName = (id: string) =>
    agents?.find((agent) => agent.id === id)?.name ?? "An agent";
  const waiting = [...(ready ?? []), ...(belowBar ?? [])];
  const week = extractionsThisWeek(extractions ?? [], now);

  return (
    <div className="space-y-6">
      <PageTop
        home={orgPath(organizationId, "/capabilities")}
        section="Capabilities"
        title="Skill evolution"
        description="Skills proposed from the organization's own work: a curator agent reads finished tasks and proposes a skill, Kriterion compares the agent with and without it, and people decide. Turn it on here, with the learning project the curator and the evaluations run in (the skill-curator kit makes one)."
        iris={{ href: `${iris}/skill-candidates`, label: "Candidates in Iris" }}
      />

      {settings === null ? (
        <Unavailable>
          Agora can&apos;t be reached right now, so the settings aren&apos;t
          shown.
        </Unavailable>
      ) : (
        <Attention
          items={curatorProblems(settings).map((text, i) => ({
            key: String(i),
            text,
          }))}
        />
      )}

      <StatTiles
        stats={[
          {
            label: "Waiting for a decision",
            value: ready && belowBar ? String(waiting.length) : "–",
            Icon: PuzzleIcon,
          },
          {
            label: "Extractions this week",
            value: extractions ? String(week.total) : "–",
            title: `${week.succeeded} proposed a candidate, ${week.failed} failed, ${week.going} going on`,
            Icon: ZapIcon,
          },
          {
            label: "Failed this week",
            value: extractions ? String(week.failed) : "–",
            Icon: AlertIcon,
          },
          {
            label: "Curator's cost this week",
            value:
              extractions && costs
                ? `${dollars(costs.weekUsd)}${costs.weekPartial ? "+" : ""}`
                : "–",
            title: costs
              ? costs.weekPartial
                ? "Some calls had no price in Pylon's catalogue, so the total is more than this."
                : "The curator's model calls, from Pylon; the comparisons' tasks count separately."
              : "Pylon can't be reached right now.",
            Icon: PulseIcon,
          },
        ]}
      />

      {settings ? (
        <Panel
          title="Settings"
          description="Off by default. The evaluations' and the curator's tasks run in the learning project as the service account, which needs editor there; their cost counts against that project's budget."
        >
          <SettingsForm
            action={saveSkillEvolutionAction.bind(null, organizationId)}
            settings={settings}
            projects={(projects ?? [])
              .filter((project) => project.status === "active")
              .map((project) => ({ id: project.id, name: project.name }))}
            serviceAccounts={(accounts ?? [])
              .filter((account) => account.status === "active")
              .map((account) => ({ id: account.id, name: account.name }))}
            templates={
              templates
                ? templates
                    .filter((template) => template.status === "active")
                    .map((template) => ({
                      id: template.id,
                      name: template.name,
                    }))
                : null
            }
          />
        </Panel>
      ) : null}

      <Panel
        title={`Waiting for a decision (${waiting.length})`}
        description="Candidates evaluated (or not evaluated, when there was nothing to compare on) and waiting for someone with agent:publish to approve, reject or send back."
      >
        {ready === null || belowBar === null ? (
          <Empty>Agora can&apos;t be reached right now.</Empty>
        ) : waiting.length === 0 ? (
          <Empty>Nothing waiting.</Empty>
        ) : (
          <Table headings={["Skill", "For", "Status", "Since"]}>
            {waiting.map((candidate) => (
              <tr key={candidate.id}>
                <Cell>
                  <OutLink href={`${iris}/skill-candidates/${candidate.id}`}>
                    {candidate.name}
                  </OutLink>
                  <span className="block text-xs text-zinc-500">
                    revision {candidate.latestRevision}
                  </span>
                </Cell>
                <Cell muted>{agentName(candidate.agentId)}</Cell>
                <Cell>
                  <ToneChip
                    tone={candidate.status === "ready" ? "good" : "warn"}
                  >
                    {candidate.status === "ready" ? "Ready" : "Below the bar"}
                  </ToneChip>
                </Cell>
                <Cell muted>{shortDate(candidate.updatedAt)}</Cell>
              </tr>
            ))}
          </Table>
        )}
      </Panel>

      <Panel
        title="The curator's extractions"
        description="Finished tasks handed to the curator, from a task's Turn into a skill in Iris or a reviewer's changes to a curator's candidate. The newest first."
      >
        {extractions === null ? (
          <Empty>Agora can&apos;t be reached right now.</Empty>
        ) : extractions.length === 0 ? (
          <Empty>
            None yet. Open a finished task in Iris and choose Turn into a skill.
          </Empty>
        ) : (
          <Table
            headings={["For", "Why", "Status", "Evidence", "Cost", "Asked"]}
          >
            {shown.map((extraction) => (
              <tr key={extraction.id}>
                <Cell>{agentName(extraction.agentId)}</Cell>
                <Cell muted>{EXTRACTION_REASON_LABEL[extraction.reason]}</Cell>
                <Cell>
                  <ToneChip
                    tone={
                      extraction.status === "succeeded"
                        ? "good"
                        : extraction.status === "failed"
                          ? "bad"
                          : "muted"
                    }
                  >
                    {EXTRACTION_STATUS_LABEL[extraction.status]}
                  </ToneChip>
                  {extraction.failure ? (
                    <span className="mt-1 block max-w-xs text-xs text-zinc-500">
                      {extraction.failure.message}
                    </span>
                  ) : null}
                  {extraction.candidateId ? (
                    <span className="mt-1 block text-xs">
                      <OutLink
                        href={`${iris}/skill-candidates/${extraction.candidateId}`}
                      >
                        The candidate
                      </OutLink>
                    </span>
                  ) : null}
                </Cell>
                <Cell muted>
                  {extraction.evidence.taskIds.length}{" "}
                  {extraction.evidence.taskIds.length === 1 ? "task" : "tasks"}
                </Cell>
                <Cell muted>
                  {costLabel(costs?.byExtraction.get(extraction.id), !costs)}
                </Cell>
                <Cell muted>{shortDate(extraction.createdAt)}</Cell>
              </tr>
            ))}
          </Table>
        )}
      </Panel>
    </div>
  );
}

/** An extraction's cost in the table. */
function costLabel(cost: ExtractionCost | undefined, unavailable: boolean) {
  if (unavailable) return "–";
  if (cost === null || cost === undefined) return "Not started";
  if (cost === "unpriced") return "No price";
  return dollars(cost);
}
