import Link from "next/link";

import { ActionButton } from "@/app/components/action-forms";
import type { EpistemeSchema } from "@/lib/api";
import {
  knowledgeTypeLabel,
  relationshipLabel,
  resourceStatusLabel,
} from "@/lib/episteme";

import { removeRelationshipAction, type ResourceRef } from "../actions";
import { RelationshipForm } from "../knowledge-forms";

/** Its links both ways, what depends on it further out, and a form to add one. */
export function Relationships({
  resource,
  relationships,
  dependents,
  candidates,
  writable,
}: {
  resource: ResourceRef;
  relationships: EpistemeSchema<"KnowledgeRelationship">[];
  dependents: EpistemeSchema<"KnowledgeDependents"> | null;
  candidates: { id: string; name: string }[];
  writable: boolean;
}) {
  const base = `/orgs/${resource.organizationId}/knowledge`;
  // Further out than its own incoming links: the ones they don't show.
  const further = (dependents?.items ?? []).filter((item) => item.distance > 1);
  return (
    <section className="space-y-3">
      <h2 className="font-medium">Links</h2>
      {relationships.length ? (
        <ul className="divide-y divide-zinc-200 rounded-md border border-zinc-200 text-sm dark:divide-zinc-800 dark:border-zinc-800">
          {relationships.map((link) => (
            <li
              key={`${link.id}:${link.direction}`}
              className="flex flex-wrap items-center gap-2 p-3"
            >
              <span className="text-zinc-600 dark:text-zinc-400">
                {relationshipLabel(link.type, link.direction)}
              </span>
              <Link
                href={`${base}/${link.other.id}`}
                className="font-medium hover:underline"
              >
                {link.other.title}
              </Link>
              <span className="text-xs text-zinc-500">
                {knowledgeTypeLabel(link.other.knowledgeType)} ·{" "}
                {resourceStatusLabel(link.other.status)}
              </span>
              {writable &&
              link.direction === "outgoing" &&
              link.type !== "supersedes" ? (
                <span className="ml-auto">
                  <ActionButton
                    action={removeRelationshipAction.bind(null, {
                      ...resource,
                      relationshipId: link.id,
                    })}
                    label="Remove"
                    pendingLabel="Removing…"
                  />
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          No links yet.
        </p>
      )}
      {further.length ? (
        <div className="space-y-1 text-sm">
          <p className="text-zinc-600 dark:text-zinc-400">
            Further out, also affected by a change here
            {dependents?.truncated ? " (the first 200)" : ""}:
          </p>
          <ul className="list-disc pl-5">
            {further.map((item) => (
              <li key={item.resource.id}>
                <Link
                  href={`${base}/${item.resource.id}`}
                  className="hover:underline"
                >
                  {item.resource.title}
                </Link>{" "}
                <span className="text-xs text-zinc-500">
                  {item.distance} links away
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {writable ? (
        <RelationshipForm resource={resource} candidates={candidates} />
      ) : null}
    </section>
  );
}
