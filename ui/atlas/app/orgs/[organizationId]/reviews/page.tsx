import Link from "next/link";
import { Suspense } from "react";

import { ArrowUpRightIcon, ClipboardCheckIcon } from "@aether-os/design";

import { listKnowledgeResources } from "@/lib/api/episteme";
import { requireAdmin } from "@/lib/auth/current";
import { config } from "@/lib/config";
import {
  knowledgeTypeLabel,
  ownerOf,
  REVIEW_WAIT_DAYS,
  reviewQueue,
} from "@/lib/governance";
import { loadKnowledgeDirectory } from "@/lib/knowledge-directory";
import { plural } from "@/lib/lists";
import { orgPath } from "@/lib/pages";

import { Chip } from "../../../components/chip";
import {
  DetailSkeleton,
  Empty,
  Panel,
  StatTiles,
} from "../../../components/detail";

type Props = PageProps<"/orgs/[organizationId]/reviews">;

/**
 * What waits on people in the organization's knowledge (Episteme): versions
 * in review, longest waiting first, with who may approve them, and approved
 * versions not yet published. Deciding and publishing happen in Iris.
 */
export default function ReviewsPage({ params }: Props) {
  return (
    <Suspense fallback={<DetailSkeleton label="Loading the reviews" />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<Props, "params">) {
  const { organizationId } = await params;
  const path = orgPath(organizationId, "/reviews");
  const { accessToken: token } = await requireAdmin(organizationId, path);
  const [resources, directory] = await Promise.all([
    listKnowledgeResources(token, organizationId),
    loadKnowledgeDirectory(token, organizationId),
  ]);
  const queue = reviewQueue(resources, new Date());
  const inReview = queue.filter((entry) => entry.state === "in_review");
  const approved = queue.filter((entry) => entry.state === "approved");
  const overdue = inReview.filter(
    (entry) => entry.waitingDays >= REVIEW_WAIT_DAYS,
  ).length;
  const iris = `${config.irisUrl}/orgs/${organizationId}/knowledge`;

  const row = (entry: (typeof queue)[number]) => {
    const { resource } = entry;
    const late =
      entry.state === "in_review" && entry.waitingDays >= REVIEW_WAIT_DAYS;
    return (
      <li
        key={resource.id}
        className="flex flex-wrap items-center justify-between gap-4 px-6 py-3.5"
      >
        <div className="min-w-0 text-sm">
          <p className="flex flex-wrap items-center gap-2">
            <Link
              href={orgPath(organizationId, `/knowledge/${resource.id}`)}
              className="font-medium hover:underline"
            >
              {resource.title}
            </Link>
            <span className="text-zinc-500">
              version {resource.openVersion?.number}
            </span>
            {late ? (
              <Chip classes="bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                {entry.waitingDays} days
              </Chip>
            ) : null}
          </p>
          <p className="mt-1 text-zinc-500">
            {knowledgeTypeLabel(resource.knowledgeType)} ·{" "}
            {directory.ownerName(ownerOf(resource))} ·{" "}
            {entry.state === "in_review"
              ? `waiting ${plural(entry.waitingDays, "day", "days")}; approved by ${
                  entry.approvers
                    .map((id) => directory.personName(id))
                    .join(", ") || "the organization's owners and admins"
                }`
              : `approved ${plural(entry.waitingDays, "day", "days")} ago, not published`}
          </p>
        </div>
        <a
          href={`${iris}/${resource.id}`}
          className="inline-flex items-center gap-1.5 text-sm text-violet-700 hover:underline dark:text-violet-300"
        >
          {entry.state === "in_review" ? "Review in Iris" : "Publish in Iris"}
          <ArrowUpRightIcon width={14} height={14} />
        </a>
      </li>
    );
  };

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-3xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
          Reviews &amp; approvals
        </h1>
        <p className="mt-2 max-w-3xl text-zinc-500">
          Knowledge waiting on people: versions in review and approved versions
          not yet published. A review waiting {REVIEW_WAIT_DAYS} days or more is
          marked. Reviewers decide and publish in Iris; a resource&apos;s
          approvers are changed on its Stewards tab.
        </p>
      </header>

      <StatTiles
        stats={[
          {
            label: "In review",
            value: String(inReview.length),
            Icon: ClipboardCheckIcon,
          },
          {
            label: `Waiting ${REVIEW_WAIT_DAYS}+ days`,
            value: String(overdue),
          },
          { label: "Approved, not published", value: String(approved.length) },
        ]}
      />

      <Panel
        title={`In review (${inReview.length})`}
        description="Longest waiting first."
      >
        {inReview.length === 0 ? (
          <Empty>Nothing is waiting for a review.</Empty>
        ) : (
          <ul className="divide-y divide-zinc-200 border-t border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
            {inReview.map(row)}
          </ul>
        )}
      </Panel>

      <Panel
        title={`Approved, not published (${approved.length})`}
        description="Approved versions become authoritative only once someone publishes them."
      >
        {approved.length === 0 ? (
          <Empty>Every approved version is published.</Empty>
        ) : (
          <ul className="divide-y divide-zinc-200 border-t border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
            {approved.map(row)}
          </ul>
        )}
      </Panel>
    </div>
  );
}
