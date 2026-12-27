import type { CatalogKind, CatalogShare } from "@/lib/api/archeion";
import { shareStatusLabel } from "@/lib/kits";

import { ActionButton } from "../../../components/action-button";
import { Card } from "../../../components/ui";
import {
  archiveItemAction,
  revokeShareAction,
  shareItemAction,
} from "./actions";
import { ShareForm } from "./share-form";

/**
 * Who the organization offered an item to (Archeion's shares): each
 * organization by name, the share's status and **Revoke**, and a form to
 * offer it to another organization by ID. Only an active item is offered;
 * the other organization's owners and admins accept it in their catalog.
 */
export function Sharing({
  organizationId,
  kind,
  itemId,
  active,
  shares,
}: {
  organizationId: string;
  kind: CatalogKind;
  itemId: string;
  active: boolean;
  shares: CatalogShare[];
}) {
  const current = shares.filter((share) => share.status !== "revoked");
  return (
    <Card>
      <p className="mb-3 text-sm text-zinc-600 dark:text-zinc-400">
        Another organization can use its published versions once it accepts your
        offer; its dependencies come from your catalog. Revoking stops it: what
        they already made stays.
      </p>
      {current.length === 0 ? (
        <p className="mb-4 text-sm text-zinc-500">Not offered to anyone.</p>
      ) : (
        <ul className="mb-4 divide-y divide-zinc-200 text-sm dark:divide-zinc-800">
          {current.map((share) => (
            <li
              key={share.id}
              className="flex flex-wrap items-center justify-between gap-4 py-2.5"
            >
              <span>
                <span className="font-medium">{share.organizationName}</span>
                <span className="ml-2 font-mono text-xs text-zinc-500">
                  {share.organizationId}
                </span>
                <span className="block text-zinc-500">
                  {shareStatusLabel(share.status)} · offered{" "}
                  {share.offeredAt.slice(0, 10)}
                </span>
              </span>
              <ActionButton
                label="Revoke"
                pendingLabel="Revoking…"
                danger
                confirm={`Stop sharing it with ${share.organizationName}? They can no longer use it.`}
                action={revokeShareAction.bind(
                  null,
                  organizationId,
                  kind,
                  itemId,
                  share.id,
                )}
              />
            </li>
          ))}
        </ul>
      )}
      {active ? (
        <ShareForm
          action={shareItemAction.bind(null, organizationId, kind, itemId)}
        />
      ) : (
        <p className="text-sm text-zinc-500">
          Archived: it can&apos;t be offered again.
        </p>
      )}
    </Card>
  );
}

/** **Archive**: final; versions stay usable by ID, the name no longer resolves. */
export function ArchiveButton({
  organizationId,
  kind,
  itemId,
  name,
}: {
  organizationId: string;
  kind: CatalogKind;
  itemId: string;
  name: string;
}) {
  return (
    <ActionButton
      label="Archive"
      pendingLabel="Archiving…"
      danger
      confirm={`Archive ${name}? It takes no new versions and references by name no longer find it. Plans and tasks that pinned a version keep working. This can't be undone.`}
      action={archiveItemAction.bind(null, organizationId, kind, itemId)}
    />
  );
}
