import { ActionButton } from "@/app/components/action-forms";
import type { KnowledgeAttachment } from "@/lib/api/episteme";
import { fileSize } from "@/lib/episteme";

import {
  convertAttachmentAction,
  removeAttachmentAction,
  type VersionRef,
} from "../actions";
import { AttachFilesForm } from "../knowledge-forms";

/**
 * A version's files: downloads, and on a draft the upload and remove
 * buttons and turning a ready file (Markdown, text, HTML, Word, PDF) into
 * the draft's Markdown, replacing it or added at the end.
 */
export function Attachments({
  version,
  attachments,
  editable,
}: {
  version: VersionRef;
  attachments: KnowledgeAttachment[];
  editable: boolean;
}) {
  if (!editable && attachments.length === 0) return null;
  const href = (id: string) =>
    `/orgs/${version.organizationId}/knowledge/${version.resourceId}/versions/${version.versionId}/attachments/${id}`;
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-medium">Files</h3>
      {attachments.length ? (
        <ul className="space-y-1 text-sm">
          {attachments.map((attachment) => (
            <li
              key={attachment.id}
              className="flex flex-wrap items-center gap-2"
            >
              {attachment.status === "ready" ? (
                <a href={href(attachment.id)} className="underline">
                  {attachment.fileName}
                </a>
              ) : (
                <span>{attachment.fileName}</span>
              )}
              <span className="text-xs text-zinc-500">
                {fileSize(attachment.sizeBytes)}
                {attachment.status === "pending" ? " · not uploaded yet" : ""}
              </span>
              {editable && attachment.status === "ready" ? (
                <>
                  <ActionButton
                    action={convertAttachmentAction.bind(null, {
                      ...version,
                      attachmentId: attachment.id,
                      mode: "replace",
                    })}
                    label="Use as content"
                    pendingLabel="Converting…"
                    confirmText={`Replace the draft's content with the text of ${attachment.fileName}? The file stays attached.`}
                  />
                  <ActionButton
                    action={convertAttachmentAction.bind(null, {
                      ...version,
                      attachmentId: attachment.id,
                      mode: "append",
                    })}
                    label="Add to content"
                    pendingLabel="Converting…"
                  />
                </>
              ) : null}
              {editable ? (
                <ActionButton
                  action={removeAttachmentAction.bind(null, {
                    ...version,
                    attachmentId: attachment.id,
                  })}
                  label="Remove"
                  pendingLabel="Removing…"
                />
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {editable ? <AttachFilesForm version={version} /> : null}
    </div>
  );
}
