"use client";

import { inputClass } from "@aether-os/design";
import type { ScaffoldOption } from "@/lib/scaffolds";

/**
 * A scaffold (docs/archeion.md): Archeion's template or starter kit, its
 * files written into the sandbox, and committed in a repository, before the
 * agent runs.
 */
export function ScaffoldFields({
  scaffolds,
  values,
  placeholders = false,
}: {
  scaffolds: ScaffoldOption[];
  values: Record<string, string | undefined> | undefined;
  /** For a template: its inputs fill `{{placeholders}}` in the parameters and path. */
  placeholders?: boolean;
}) {
  const current = values?.scaffoldVersionId;
  if (scaffolds.length === 0 && !current) {
    return null;
  }
  return (
    <fieldset className="space-y-2 rounded border border-zinc-200 p-3 text-sm dark:border-zinc-800">
      <legend className="px-1">
        Starting point <span className="text-zinc-500">(optional)</span>
      </legend>
      <label className="block">
        Scaffold from
        <select
          key={values?.scaffoldVersionId}
          name="scaffoldVersionId"
          defaultValue={values?.scaffoldVersionId ?? ""}
          className={inputClass}
        >
          <option value="">Nothing: the agent starts from scratch</option>
          {current && !scaffolds.some((o) => o.versionId === current) ? (
            <option value={current}>
              The version it names now ({current})
            </option>
          ) : null}
          {scaffolds.map((option) => (
            <option
              key={option.versionId}
              value={option.versionId}
              title={option.description}
            >
              {option.label}
            </option>
          ))}
        </select>
      </label>
      <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
        <label className="block">
          Parameters <span className="text-zinc-500">(JSON)</span>
          <textarea
            name="scaffoldParameters"
            rows={3}
            placeholder={'{ "name": "Invoice" }'}
            defaultValue={values?.scaffoldParameters}
            className={`${inputClass} font-mono text-xs`}
          />
        </label>
        <label className="block">
          Path <span className="text-zinc-500">(optional)</span>
          <input
            name="scaffoldPath"
            placeholder="The repository's root, or app"
            defaultValue={values?.scaffoldPath}
            className={inputClass}
          />
        </label>
      </div>
      <p className="text-xs text-zinc-500">
        Its files are written before the agent runs, which builds on them; in a
        repository they&apos;re committed first. The agent version needs a
        sandbox, and Archeion checks the parameters when the task is created.
        {placeholders
          ? " The parameters' strings and the path can use the inputs' {{placeholders}}; a project template extending one with a scaffold inherits it."
          : ""}
      </p>
    </fieldset>
  );
}
