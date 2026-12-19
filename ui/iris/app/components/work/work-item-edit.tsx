import Link from "next/link";
import { redirect } from "next/navigation";

import { getWorkItem } from "@/lib/api/ergon";
import {
  workFieldsOf,
  workItemPath,
  workPath,
  type WorkScope,
} from "@/lib/work";

import { EditWorkItemForm } from "./work-forms";

/**
 * Changing a work item's content: its title, kind, priority, due date,
 * brief and review (its status moves on its page). A work item of another
 * scope is changed in its own; a cancelled one can't be changed.
 */
export async function WorkItemEdit({
  token,
  scope,
  workItemId,
  crumbs,
}: {
  token: string;
  scope: WorkScope;
  workItemId: string;
  crumbs: { href: string; label: string }[];
}) {
  const item = await getWorkItem(token, scope.organizationId, workItemId);
  if (item.projectId !== scope.projectId)
    redirect(`${workItemPath(item)}/edit`);
  const path = `${workPath(scope)}/${workItemId}`;
  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          {crumbs.map((crumb) => (
            <span key={crumb.href}>
              <Link href={crumb.href} className="underline">
                {crumb.label}
              </Link>{" "}
              /{" "}
            </span>
          ))}
          <Link href={workPath(scope)} className="underline">
            Work
          </Link>{" "}
          /{" "}
          <Link href={path} className="underline">
            {item.title}
          </Link>
        </p>
        <h1 className="text-3xl font-bold tracking-tight">Edit work</h1>
      </div>
      {item.status === "cancelled" ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Cancelled work can&apos;t be changed: reopen it first.
        </p>
      ) : (
        <EditWorkItemForm
          workItem={{ ...scope, workItemId }}
          version={item.version}
          initial={workFieldsOf(item)}
        />
      )}
    </div>
  );
}
