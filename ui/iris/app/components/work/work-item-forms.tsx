"use client";

import { useActionState, useState } from "react";

import {
  buttonClass,
  FormError,
  inputClass,
  secondaryButtonClass,
} from "@aether-os/harmonia";
import { ARTIFACT_ROLES, HANDOFF_KINDS, LINKABLE_KINDS } from "@/lib/work";

import type { FormState } from "@/app/orgs/[organizationId]/projects/[projectId]/actions";
import {
  addWorkCommentAction,
  editWorkCommentAction,
  linkWorkArtifactAction,
  requestWorkHandoffAction,
  type WorkItemRef,
} from "./actions";
import { Select, type Option } from "./work-forms";

/** A new comment on the work item. */
export function CommentForm({ workItem }: { workItem: WorkItemRef }) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    addWorkCommentAction.bind(null, workItem),
    {},
  );
  return (
    <form action={action} className="space-y-2">
      <FormError error={state.error} />
      <label className="block text-sm">
        Comment <span className="text-zinc-500">(Markdown)</span>
        <textarea
          name="body"
          rows={3}
          required
          maxLength={20000}
          defaultValue={state.values?.body}
          className={inputClass}
        />
      </label>
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Posting…" : "Comment"}
      </button>
    </form>
  );
}

/** Changing the person's own comment: its earlier text is kept by Ergon. */
export function EditCommentForm({
  workItem,
  commentId,
  version,
  body,
}: {
  workItem: WorkItemRef;
  commentId: string;
  version: number;
  body: string;
}) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState<FormState, FormData>(
    async (previous: FormState, form: FormData) => {
      const result = await editWorkCommentAction(
        { ...workItem, commentId, version },
        previous,
        form,
      );
      if (!result.error) setOpen(false);
      return result;
    },
    {},
  );
  if (!open)
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={secondaryButtonClass}
      >
        Edit
      </button>
    );
  return (
    <form action={action} className="w-full space-y-2">
      <FormError error={state.error} />
      <textarea
        name="body"
        rows={3}
        required
        maxLength={20000}
        defaultValue={state.values?.body ?? body}
        aria-label="Comment"
        className={inputClass}
      />
      <div className="flex gap-2">
        <button type="submit" disabled={pending} className={buttonClass}>
          {pending ? "Saving…" : "Save"}
        </button>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className={secondaryButtonClass}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

/** Links a pull request, a web page or (in a project) a knowledge item to the work. */
export function ArtifactLinkForm({
  workItem,
  knowledge,
}: {
  workItem: WorkItemRef;
  /** The project's accepted knowledge items; none outside a project. */
  knowledge: Option[];
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    linkWorkArtifactAction.bind(null, workItem),
    {},
  );
  const values = state.values ?? {};
  const kinds = LINKABLE_KINDS.filter(
    (kind) => kind.value !== "knowledge_item" || knowledge.length > 0,
  );
  const [kind, setKind] = useState(values.kind ?? "pull_request");
  return (
    <form action={action} className="space-y-2">
      <FormError error={state.error} />
      <div className="flex flex-wrap items-end gap-2">
        <label className="block text-sm">
          Link
          <select
            name="kind"
            value={kind}
            onChange={(event) => setKind(event.target.value)}
            className={inputClass}
          >
            {kinds.map((entry) => (
              <option key={entry.value} value={entry.value}>
                {entry.label}
              </option>
            ))}
          </select>
        </label>
        {kind === "knowledge_item" ? (
          <label className="block grow text-sm">
            Knowledge
            <Select
              name="knowledgeItemId"
              choices={[{ value: "", label: "Choose…" }, ...knowledge]}
              values={values}
              fallback=""
            />
          </label>
        ) : (
          <label className="block grow text-sm">
            {kind === "pull_request"
              ? "Pull request (its URL, or owner/name#number)"
              : "Address"}
            <input
              name="where"
              required
              maxLength={2000}
              defaultValue={values.where}
              placeholder={
                kind === "pull_request"
                  ? "https://github.com/acme/app/pull/12"
                  : "https://"
              }
              className={inputClass}
            />
          </label>
        )}
        <label className="block text-sm">
          As
          <Select
            name="role"
            choices={ARTIFACT_ROLES}
            values={values}
            fallback={kind === "pull_request" ? "output" : "reference"}
          />
        </label>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <label className="block grow text-sm">
          Title <span className="text-zinc-500">(optional)</span>
          <input
            name="title"
            maxLength={200}
            defaultValue={values.title}
            className={inputClass}
          />
        </label>
        <button type="submit" disabled={pending} className={buttonClass}>
          {pending ? "Linking…" : "Link"}
        </button>
      </div>
      <p className="text-xs text-zinc-500">
        Files and the outputs of agents&apos; tasks are linked where
        they&apos;re made. Linking checks nothing about the content: opening it
        does.
      </p>
    </form>
  );
}

/** Asks someone to review the work, help with it, take it on or take it over. */
export function HandoffForm({
  workItem,
  groups,
}: {
  workItem: WorkItemRef;
  /** Who can be asked, grouped (agents, councils, people, teams). */
  groups: { label: string; options: Option[] }[];
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    requestWorkHandoffAction.bind(null, workItem),
    {},
  );
  const values = state.values ?? {};
  if (groups.length === 0) return null;
  return (
    <form action={action} className="space-y-2">
      <FormError error={state.error} />
      <div className="flex flex-wrap items-end gap-2">
        <label className="block text-sm">
          Ask
          <select
            key={`to:${values.to}`}
            name="to"
            defaultValue={values.to ?? ""}
            className={inputClass}
          >
            <option value="">Choose…</option>
            {groups.map((group) => (
              <optgroup key={group.label} label={group.label}>
                {group.options.map((entry) => (
                  <option key={entry.value} value={entry.value}>
                    {entry.label}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        <label className="block text-sm">
          To
          <Select
            name="kind"
            choices={HANDOFF_KINDS}
            values={values}
            fallback="review"
          />
        </label>
        <label className="block grow text-sm">
          Why
          <input
            name="reason"
            required
            maxLength={2000}
            defaultValue={values.reason}
            className={inputClass}
          />
        </label>
        <button type="submit" disabled={pending} className={buttonClass}>
          {pending ? "Asking…" : "Ask"}
        </button>
      </div>
      <p className="text-xs text-zinc-500">
        {HANDOFF_KINDS.map((kind) => `${kind.label}: ${kind.hint}`).join(". ")}.
        Its status doesn&apos;t change: submitting it for review is still a step
        of its own.
      </p>
    </form>
  );
}
