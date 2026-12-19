import Link from "next/link";
import { Suspense } from "react";

import {
  BookIcon,
  CheckCircleIcon,
  ClipboardCheckIcon,
  InboxIcon,
  largeButtonClass,
  OverviewSkeleton,
  PageHeader,
  PlusIcon,
  StatTiles,
} from "@aether-os/harmonia";

import { listKnowledgeResources } from "@/lib/api/episteme";
import { listDepartments, listPersons, listProjects } from "@/lib/api/polis";
import { requireAdmin } from "@/lib/auth/current";
import { knowledgeRows } from "@/lib/knowledge";
import { orgPath } from "@/lib/pages";

import { KnowledgeTable } from "./knowledge-table";

type Props = PageProps<"/orgs/[organizationId]/knowledge">;

/**
 * The organization's governed knowledge (Episteme): totals, then every
 * policy, procedure, runbook and so on, to search, filter and open; and a
 * new one.
 */
export default function Knowledge({ params }: Props) {
  return (
    <Suspense fallback={<OverviewSkeleton label="Loading knowledge" />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<Props, "params">) {
  const { organizationId } = await params;
  const path = orgPath(organizationId, "/knowledge");
  const { accessToken: token } = await requireAdmin(organizationId, path);
  const [current, archived, persons, departments, projects] = await Promise.all(
    [
      listKnowledgeResources(token, organizationId),
      listKnowledgeResources(token, organizationId, { archived: true }),
      listPersons(token, organizationId),
      listDepartments(token, organizationId),
      listProjects(token, organizationId),
    ],
  );
  const open = (state: string) =>
    current.filter((resource) => resource.openVersion?.state === state).length;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: "Organization", href: orgPath(organizationId) },
          { label: "Knowledge resources" },
        ]}
        title="Knowledge resources"
        count={current.length}
        description="The organization's policies, procedures, runbooks and handbooks. Once published, agents find and follow them where they apply."
      >
        <Link href={`${path}/new`} className={largeButtonClass}>
          <PlusIcon width={18} height={18} />
          New resource
        </Link>
      </PageHeader>

      <StatTiles
        stats={[
          { label: "Resources", value: current.length, Icon: BookIcon },
          {
            label: "Published",
            value: current.filter((r) => r.publishedVersion).length,
            Icon: CheckCircleIcon,
          },
          { label: "Drafts", value: open("draft"), Icon: InboxIcon },
          {
            label: "In review",
            value: open("in_review"),
            Icon: ClipboardCheckIcon,
          },
        ]}
      />

      <KnowledgeTable
        rows={knowledgeRows(
          [...current, ...archived],
          persons,
          departments,
          projects,
        )}
        base={path}
      />
    </div>
  );
}
