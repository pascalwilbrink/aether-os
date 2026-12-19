import { Suspense } from "react";

import {
  ClipboardCheckIcon,
  DataTable,
  IconTile,
  NameCell,
  OverviewSkeleton,
  PageHeader,
  shortDate,
  tintOf,
} from "@aether-os/harmonia";

import {
  listKnowledgeResources,
  listKnowledgeVersions,
  type KnowledgeResource,
  type KnowledgeVersionSummary,
} from "@/lib/api/episteme";
import { listOrganizationUsers } from "@/lib/api/pistis";
import { listDepartments, listPersons, listProjects } from "@/lib/api/polis";
import { requireAdmin } from "@/lib/auth/current";
import {
  actorName,
  approvedOf,
  mayDo,
  mayHaveApproved,
  ownedBy,
  personsOfUser,
  typeLabel,
} from "@/lib/knowledge";
import { orgPath } from "@/lib/pages";

type Props = PageProps<"/orgs/[organizationId]/reviews">;

interface Waiting {
  resource: KnowledgeResource;
  version: KnowledgeVersionSummary;
}

/**
 * The knowledge that waits for someone (Episteme): versions in review, and
 * approved ones nobody has published yet. Each is decided on its own page,
 * beside what it says.
 */
export default function Reviews({ params }: Props) {
  return (
    <Suspense
      fallback={<OverviewSkeleton label="Loading reviews" totals={false} />}
    >
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<Props, "params">) {
  const { organizationId } = await params;
  const { accessToken: token, sub } = await requireAdmin(
    organizationId,
    orgPath(organizationId, "/reviews"),
  );
  const [resources, persons, departments, projects, users] = await Promise.all([
    listKnowledgeResources(token, organizationId),
    listPersons(token, organizationId),
    listDepartments(token, organizationId),
    listProjects(token, organizationId),
    listOrganizationUsers(token, organizationId),
  ]);
  const inReview = resources.flatMap((resource): Waiting[] =>
    resource.openVersion?.state === "in_review"
      ? [{ resource, version: resource.openVersion }]
      : [],
  );
  const approved = (
    await Promise.all(
      resources.filter(mayHaveApproved).map(async (resource) => {
        const version = approvedOf(
          await listKnowledgeVersions(token, organizationId, resource.id),
        );
        return version ? [{ resource, version }] : [];
      }),
    )
  ).flat();

  const names = new Map(users.map((user) => [user.id, user.displayName]));
  const me = personsOfUser(persons, sub);
  const table = (
    rows: Waiting[],
    empty: string,
    since: (version: KnowledgeVersionSummary) => string | null,
    who: (row: Waiting) => string,
  ) => (
    <DataTable
      minWidth={720}
      rows={rows}
      rowKey={({ version }) => version.id}
      empty={empty}
      columns={[
        {
          key: "resource",
          label: "Resource",
          cell: ({ resource, version }) => (
            <NameCell
              name={resource.title}
              detail={`${typeLabel(resource.knowledgeType)} · version ${version.number}`}
              icon={
                <IconTile
                  Icon={ClipboardCheckIcon}
                  tint={tintOf(resource.id)}
                />
              }
              href={orgPath(
                organizationId,
                `/knowledge/${resource.id}?version=${version.id}`,
              )}
            />
          ),
        },
        {
          key: "ownedBy",
          label: "Belongs to",
          cell: ({ resource }) => ownedBy(resource, departments, projects),
        },
        {
          key: "author",
          label: "Written by",
          cell: ({ version }) => actorName(version.authoredBy, names),
        },
        { key: "who", label: "Waits for", cell: who },
        {
          key: "since",
          label: "Since",
          nowrap: true,
          cell: ({ version }) => {
            const at = since(version);
            return at ? shortDate(at) : "—";
          },
        },
      ]}
    />
  );

  return (
    <div className="space-y-8">
      <PageHeader
        breadcrumbs={[
          { label: "Organization", href: orgPath(organizationId) },
          { label: "Reviews & approvals" },
        ]}
        title="Reviews & approvals"
        count={inReview.length + approved.length}
        description="Knowledge that waits for someone: to be approved, or to be published once it is."
      />
      <section className="space-y-3">
        <h2 className="font-medium">To review</h2>
        {table(
          inReview,
          "Nothing waits for a review.",
          (version) => version.submittedAt,
          ({ resource, version }) =>
            mayDo(resource, version, sub, me).approve
              ? "You"
              : resource.stewards
                  .filter((steward) => steward.role === "approver")
                  .map(
                    (steward) =>
                      persons.find((p) => p.id === steward.personId)?.name ??
                      "Deleted person",
                  )
                  .join(" or "),
        )}
      </section>
      <section className="space-y-3">
        <h2 className="font-medium">To publish</h2>
        {table(
          approved,
          "Nothing waits to be published.",
          (version) => version.approvedAt,
          () => "You",
        )}
      </section>
    </div>
  );
}
