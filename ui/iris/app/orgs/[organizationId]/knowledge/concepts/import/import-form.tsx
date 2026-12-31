"use client";

import Link from "next/link";
import { useActionState, useState } from "react";

import { buttonClass, FormError, inputClass } from "@aether-os/design";

import type { Steward } from "@/lib/episteme";

import { type ImportState, importConceptsAction } from "../../actions";
import { ScopeFields, StewardsEditor } from "../../knowledge-forms";

type Choice = { id: string; name: string };

/** A glossary file read in the browser into the content field, then sent whole. */
export function ImportConceptsForm({
  organizationId,
  persons,
  departments,
  teams,
  projects,
  initialStewards,
}: {
  organizationId: string;
  persons: { id: string; name: string; email: string }[];
  departments: Choice[];
  teams: Choice[];
  projects: Choice[];
  initialStewards: Steward[];
}) {
  const [state, action, pending] = useActionState<ImportState, FormData>(
    importConceptsAction.bind(null, organizationId),
    {},
  );
  const start = state.values ?? {};
  const [content, setContent] = useState(start.content ?? "");
  const [format, setFormat] = useState(start.format ?? "csv");
  let stewards = initialStewards;
  try {
    if (state.values?.stewards) stewards = JSON.parse(state.values.stewards);
  } catch {}
  const base = `/orgs/${organizationId}/knowledge`;

  return (
    <div className="space-y-6">
      <form action={action} className="space-y-4">
        <FormError error={state.error} />
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm">
            Format
            <select
              name="format"
              value={format}
              onChange={(event) => setFormat(event.target.value)}
              className={inputClass}
            >
              <option value="csv">CSV glossary</option>
              <option value="jsonld">SKOS in JSON-LD</option>
            </select>
          </label>
          <label className="block text-sm">
            Owned by{" "}
            <span className="text-zinc-500">
              (every concept; can&apos;t change later)
            </span>
            <select
              key={`owner:${start.owner}`}
              name="owner"
              defaultValue={start.owner ?? "organization"}
              className={inputClass}
            >
              <option value="organization">The organization</option>
              {departments.length ? (
                <optgroup label="A department">
                  {departments.map((d) => (
                    <option key={d.id} value={`department:${d.id}`}>
                      {d.name}
                    </option>
                  ))}
                </optgroup>
              ) : null}
              {projects.length ? (
                <optgroup label="A project">
                  {projects.map((p) => (
                    <option key={p.id} value={`project:${p.id}`}>
                      {p.name}
                    </option>
                  ))}
                </optgroup>
              ) : null}
            </select>
          </label>
          <label className="block text-sm sm:col-span-2">
            The file
            <input
              type="file"
              accept={
                format === "csv"
                  ? ".csv,text/csv"
                  : ".jsonld,.json,application/ld+json"
              }
              onChange={async (event) => {
                const file = event.target.files?.[0];
                if (!file) return;
                setContent(await file.text());
                if (/\.(jsonld|json)$/i.test(file.name)) setFormat("jsonld");
                else if (/\.csv$/i.test(file.name)) setFormat("csv");
              }}
              className={inputClass}
            />
          </label>
          <label className="block text-sm sm:col-span-2">
            Its content{" "}
            <span className="text-zinc-500">
              {format === "csv"
                ? "(a header with label and definition; synonyms, broader and examples optional, separated by ; or |, “Not:” before a counterexample)"
                : "(skos:Concept nodes with prefLabel and definition; broader within the file)"}
            </span>
            <textarea
              name="content"
              rows={10}
              value={content}
              onChange={(event) => setContent(event.target.value)}
              placeholder={
                format === "csv"
                  ? "label,definition,synonyms,broader\nP1 incident,An outage of a paid feature for every customer.,P1;Sev 1,Incident"
                  : '{"@context": {"skos": "http://www.w3.org/2004/02/skos/core#"}, "@graph": […]}'
              }
              className={`${inputClass} font-mono text-xs`}
            />
          </label>
          <label className="block text-sm sm:col-span-2">
            Tags{" "}
            <span className="text-zinc-500">
              (comma-separated; “imported” is added)
            </span>
            <input
              name="tags"
              defaultValue={start.tags}
              className={inputClass}
            />
          </label>
        </div>
        <ScopeFields
          departments={departments}
          teams={teams}
          projects={projects}
          checked={start}
        />
        <StewardsEditor persons={persons} initial={stewards} />
        <button type="submit" disabled={pending} className={buttonClass}>
          {pending ? "Importing…" : "Import as drafts"}
        </button>
      </form>

      {state.notice ? (
        <section role="status" className="space-y-3 text-sm">
          <p className="text-emerald-700 dark:text-emerald-300">
            {state.notice}
          </p>
          {state.created?.length ? (
            <ul className="list-disc space-y-1 pl-5">
              {state.created.map((entry) => (
                <li key={entry.resourceId}>
                  <Link
                    href={`${base}/${entry.resourceId}`}
                    className="underline"
                  >
                    {entry.prefLabel}
                  </Link>{" "}
                  <span className="text-zinc-500">({entry.source})</span>
                  {entry.unresolved?.length ? (
                    <span className="text-amber-700 dark:text-amber-300">
                      {" "}
                      broader not found: {entry.unresolved.join(", ")}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
          {state.skipped?.length ? (
            <>
              <p className="font-medium">Skipped</p>
              <ul className="list-disc space-y-1 pl-5 text-zinc-600 dark:text-zinc-400">
                {state.skipped.map((entry, index) => (
                  <li key={`${entry.source}:${index}`}>
                    {entry.source}: {entry.detail}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
