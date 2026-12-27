import { Suspense } from "react";

import {
  AgentIcon,
  ClipboardCheckIcon,
  ShieldCheckIcon,
  ShieldIcon,
} from "@aether-os/design";

import { listProjects } from "@/lib/api/polis";
import {
  listPolicySets,
  listPolicySetVersions,
  type PolicySetVersion,
} from "@/lib/api/themis";
import { requireAdmin } from "@/lib/auth/current";
import { config } from "@/lib/config";
import { orgPath, orNull } from "@/lib/pages";
import {
  policyAttention,
  policyGroups,
  policySetRows,
  policySetState,
  policyTotals,
} from "@/lib/policies";
import { loadPublishedAgents } from "@/lib/published-agents";

import {
  DetailSkeleton,
  Empty,
  Panel,
  StatTiles,
  shortDate,
} from "../../../components/detail";
import {
  AgentNames,
  Attention,
  Cell,
  OutLink,
  PageTop,
  Table,
  ToneChip,
  Unavailable,
} from "../../../components/oversight";

type Props = PageProps<"/orgs/[organizationId]/policies">;

/**
 * The organization's policy sets (Themis): its own, each project's and the
 * agent sets agent versions pin, with what applies now, drafts waiting and
 * which agents pin what. Read only: written, checked with OPA and published
 * in Iris.
 */
export default function PoliciesPage({ params }: Props) {
  return (
    <Suspense fallback={<DetailSkeleton label="Loading the policies" />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<Props, "params">) {
  const { organizationId } = await params;
  const { accessToken: token } = await requireAdmin(
    organizationId,
    orgPath(organizationId, "/policies"),
  );
  const [projects, agents] = await Promise.all([
    listProjects(token, organizationId),
    orNull(loadPublishedAgents(token, organizationId)),
  ]);
  const active = projects.filter((project) => project.status === "active");
  // Themis is this page's source: if it doesn't answer, the error page says so.
  const sets = (
    await Promise.all([
      listPolicySets(token, organizationId),
      ...active.map((project) =>
        listPolicySets(token, organizationId, project.id),
      ),
    ])
  ).flat();
  const versions = await Promise.all(
    sets.map(
      async (set) =>
        [
          set.id,
          await listPolicySetVersions(token, organizationId, set.id),
        ] as [string, PolicySetVersion[]],
    ),
  );
  const rows = policySetRows(
    sets,
    new Map(versions),
    new Map(projects.map((project) => [project.id, project.name])),
    (agents ?? []).map((agent) => ({
      id: agent.id,
      name: agent.name,
      policySetVersionId: agent.version.policySetVersionId,
    })),
  );
  const totals = policyTotals(rows);
  const iris = `${config.irisUrl}/orgs/${organizationId}/policies`;

  return (
    <div className="space-y-6">
      <PageTop
        home={orgPath(organizationId)}
        section="Platform"
        title="Policies"
        count={totals.sets}
        description="Rego policy sets that Themis serves to OPA, which checks every model input, tool call and output of the organization's agents. The strictest decision of every set that applies wins. Sets are written, checked and published in Iris."
        iris={{ href: iris, label: "Manage in Iris" }}
      />

      <StatTiles
        stats={[
          {
            label: "Policy sets",
            value: String(totals.sets),
            Icon: ShieldIcon,
          },
          {
            label: "Enforced",
            value: String(totals.enforced),
            title: "Active sets with a published version",
            Icon: ShieldCheckIcon,
          },
          {
            label: "Drafts waiting",
            value: String(totals.drafts),
            title: "Active sets with a draft not yet published",
            Icon: ClipboardCheckIcon,
          },
          {
            label: "Agents pinning a set",
            value: String(totals.pinningAgents),
            Icon: AgentIcon,
          },
        ]}
      />

      <Attention items={policyAttention(rows)} />
      {agents === null ? (
        <Unavailable>
          Agora can&apos;t be reached right now, so which agents pin each agent
          set isn&apos;t shown.
        </Unavailable>
      ) : null}

      {rows.length === 0 ? (
        <Panel title="No policy sets yet">
          <Empty>
            Only the platform&apos;s base policies apply. Write the
            organization&apos;s first set in Iris.
          </Empty>
        </Panel>
      ) : (
        policyGroups(rows).map((group) => (
          <Panel
            key={group.value}
            title={`${group.label} (${group.rows.length})`}
            description={group.description}
          >
            <Table
              headings={[
                "Set",
                ...(group.value === "project" ? ["Project"] : []),
                "State",
                "Draft",
                ...(group.value === "agent" ? ["Pinned by"] : ["Updated"]),
              ]}
            >
              {group.rows.map((row) => {
                const state = policySetState(row);
                return (
                  <tr key={row.id}>
                    <Cell>
                      <OutLink href={`${iris}/${row.id}`}>{row.name}</OutLink>
                      {row.description ? (
                        <span className="mt-1 block max-w-md text-xs text-zinc-500">
                          {row.description}
                        </span>
                      ) : null}
                    </Cell>
                    {group.value === "project" ? (
                      <Cell>
                        {row.project ? (
                          <OutLink href={`${iris}?project=${row.project.id}`}>
                            {row.project.name}
                          </OutLink>
                        ) : null}
                      </Cell>
                    ) : null}
                    <Cell>
                      <ToneChip tone={state.tone}>{state.label}</ToneChip>
                      {row.published ? (
                        <span className="mt-1 block text-xs text-zinc-500">
                          {row.published.modules}{" "}
                          {row.published.modules === 1 ? "module" : "modules"}
                          {row.published.publishedAt
                            ? ` · published ${shortDate(row.published.publishedAt)}`
                            : ""}
                        </span>
                      ) : null}
                    </Cell>
                    <Cell muted>
                      {row.draft === null ? "—" : `Version ${row.draft}`}
                    </Cell>
                    {group.value === "agent" ? (
                      <Cell>
                        <AgentNames
                          agentsBase={orgPath(organizationId, "/agents")}
                          agents={row.pinnedBy}
                          note={(i) => {
                            const pin = row.pinnedBy[i];
                            return (
                              <span
                                className={`text-xs ${pin.current ? "text-zinc-500" : "text-amber-600 dark:text-amber-400"}`}
                              >
                                {" "}
                                (v{pin.version}
                                {pin.current ? "" : ", not the published one"})
                              </span>
                            );
                          }}
                        />
                      </Cell>
                    ) : (
                      <Cell muted>{shortDate(row.updatedAt)}</Cell>
                    )}
                  </tr>
                );
              })}
            </Table>
          </Panel>
        ))
      )}
    </div>
  );
}
