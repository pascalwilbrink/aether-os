import Link from "next/link";

import type { CatalogKind, CatalogVersion } from "@/lib/api/archeion";
import { versionActions } from "@/lib/kits";

import { ActionButton } from "../../../components/action-button";
import { Card } from "../../../components/ui";
import { downloadPackageAction, versionAction } from "./actions";

/**
 * A template's or kit's versions, newest first: each one's status, and for
 * the organization's own (not the shared catalog's) **Publish** for the
 * draft, **Deprecate** for a published one (`org:template:publish`) and
 * **Download** of its package. `chosenId` is the one the page shows;
 * the others link to it (`?version=`).
 */
export function Versions({
  organizationId,
  kind,
  itemId,
  versions,
  chosenId,
  own,
  base,
  chosenLabel,
}: {
  organizationId: string;
  kind: CatalogKind;
  itemId: string;
  versions: CatalogVersion[];
  chosenId: string | null;
  /** The organization's own item, whose versions it may change. */
  own: boolean;
  base: string;
  chosenLabel: string;
}) {
  if (versions.length === 0) {
    return <p className="text-sm text-zinc-500">No versions yet.</p>;
  }
  return (
    <Card>
      <ul className="divide-y divide-zinc-200 text-sm dark:divide-zinc-800">
        {versions.map((v) => (
          <li
            key={v.id}
            className="flex flex-wrap items-center justify-between gap-4 py-2.5"
          >
            <span>
              <span className="font-medium">v{v.version}</span>
              <span className="ml-2 text-zinc-500">
                {v.status}
                {v.publishedAt
                  ? ` · published ${v.publishedAt.slice(0, 10)}`
                  : ""}
              </span>
            </span>
            <span className="flex flex-wrap items-center gap-3">
              {v.id === chosenId ? (
                <span className="text-zinc-500">{chosenLabel}</span>
              ) : (
                <Link
                  href={`${base}?version=${v.id}`}
                  className="text-violet-600 hover:text-violet-500 dark:text-violet-400"
                >
                  {kind === "starter-kits" ? "Use this version" : "Show it"}
                </Link>
              )}
              {own
                ? versionActions(v.status).map((action) => (
                    <ActionButton
                      key={action}
                      label={action === "publish" ? "Publish" : "Deprecate"}
                      pendingLabel={
                        action === "publish" ? "Publishing…" : "Deprecating…"
                      }
                      confirm={
                        action === "publish"
                          ? `Publish v${v.version}? A published version never changes again.`
                          : `Deprecate v${v.version}? References find it only when they name it exactly.`
                      }
                      action={versionAction.bind(
                        null,
                        organizationId,
                        kind,
                        itemId,
                        v.id,
                        v.revision,
                        action,
                      )}
                    />
                  ))
                : null}
              {own ? (
                <ActionButton
                  label="Download"
                  pendingLabel="Downloading…"
                  action={downloadPackageAction.bind(
                    null,
                    organizationId,
                    kind,
                    itemId,
                    v.id,
                  )}
                />
              ) : null}
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
