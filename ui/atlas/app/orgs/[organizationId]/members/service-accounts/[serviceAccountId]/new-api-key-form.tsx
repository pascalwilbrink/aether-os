"use client";

import { useActionState, useState } from "react";

import {
  buttonClass,
  FormError,
  inputClass,
  secondaryButtonClass,
} from "@aether-os/design";

import { DEFAULT_KEY_EXPIRY, KEY_EXPIRY_CHOICES } from "@/lib/api-keys";

import type { ApiKeyFormState } from "./actions";

/**
 * A new API key: what it's for, how long it lasts, and optionally the one
 * project and the agents its tokens are limited to (docs/agent-calls.md);
 * then the key, shown once.
 */
export function NewApiKeyForm({
  action,
  projects,
  agents,
}: {
  action: (state: ApiKeyFormState, form: FormData) => Promise<ApiKeyFormState>;
  projects: { id: string; name: string }[];
  agents: { id: string; name: string }[];
}) {
  const [state, run, pending] = useActionState(action, {});
  const typed = state.values?.text;
  return (
    <div className="space-y-4">
      <form action={run} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
          <label className="block text-sm">
            What it&apos;s for
            <input
              name="name"
              required
              maxLength={200}
              placeholder="e.g. GitHub Actions deploy"
              defaultValue={typed?.name}
              className={inputClass}
            />
          </label>
          <label className="block text-sm">
            Expires
            <select
              key={typed?.expiry}
              name="expiry"
              defaultValue={typed?.expiry ?? DEFAULT_KEY_EXPIRY}
              className={inputClass}
            >
              {KEY_EXPIRY_CHOICES.map(({ value, label }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="block text-sm">
          Limited to
          <select
            key={typed?.projectId}
            name="projectId"
            defaultValue={typed?.projectId ?? ""}
            className={inputClass}
          >
            <option value="">The whole organization</option>
            {projects.map(({ id, name }) => (
              <option key={id} value={id}>
                Project {name}
              </option>
            ))}
          </select>
        </label>
        {agents.length > 0 ? (
          <fieldset className="text-sm">
            <legend>Agents it may call</legend>
            <p className="text-zinc-500">
              None checked: any agent the account&apos;s role lets it call.
            </p>
            <div className="mt-1 grid gap-1 sm:grid-cols-2">
              {agents.map(({ id, name }) => (
                <label key={id} className="flex items-center gap-2">
                  <input type="checkbox" name="agentIds" value={id} />
                  {name}
                </label>
              ))}
            </div>
          </fieldset>
        ) : null}
        <button type="submit" disabled={pending} className={buttonClass}>
          {pending ? "Creating…" : "Create API key"}
        </button>
        <FormError error={state.error} />
      </form>
      {state.created ? <CreatedKey {...state.created} /> : null}
    </div>
  );
}

function CreatedKey({ name, key }: { name: string; key: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div
      role="status"
      className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm dark:border-amber-700 dark:bg-amber-950/40"
    >
      <p className="font-medium">
        {name}: copy the key now. It won&apos;t be shown again.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <code className="min-w-0 flex-1 break-all rounded bg-white px-2 py-1.5 font-mono text-xs dark:bg-zinc-900">
          {key}
        </code>
        <button
          type="button"
          className={secondaryButtonClass}
          onClick={() =>
            navigator.clipboard.writeText(key).then(
              () => setCopied(true),
              () => setCopied(false),
            )
          }
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <p className="text-zinc-600 dark:text-zinc-400">
        Exchange it for an access token at Pistis&apos;s token endpoint (token
        exchange, client <code>api-key</code>). Keep it in a secret store, never
        in code. With it, an editor&apos;s account calls a project&apos;s agents
        over AG-UI at Hephaestus&apos;s{" "}
        <code>
          …/projects/&#123;projectId&#125;/agents/&#123;agentId&#125;/agui
        </code>
        .
      </p>
    </div>
  );
}
