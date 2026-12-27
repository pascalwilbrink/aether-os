"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "next/navigation";

import { inputClass } from "@aether-os/design";
import {
  fieldValuesOf,
  parameterFields,
  parametersFromJson,
  parametersOf,
  type ParameterField,
} from "@/lib/scaffold-parameters";
import { scaffoldSourceQuery, type ScaffoldOption } from "@/lib/scaffolds";

type Schema =
  | { status: "none" }
  | { status: "loading"; versionId: string }
  | { status: "ready"; versionId: string; fields: ParameterField[] }
  | { status: "failed"; versionId: string; message: string };

/**
 * A scaffold (docs/archeion.md): Archeion's template or starter kit, its
 * files written into the sandbox, and committed in a repository, before the
 * agent runs. Its parameters are a field each, from the chosen version's
 * schema (read through `…/scaffolds/[versionId]`), or their JSON: either
 * way the form sends `scaffoldParameters` as JSON.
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
  const { organizationId } = useParams<{ organizationId: string }>();
  const current = values?.scaffoldVersionId;
  const [versionId, setVersionId] = useState(current ?? "");
  const [schema, setSchema] = useState<Schema>({ status: "none" });
  const [mode, setMode] = useState<"fields" | "json">("fields");
  const [json, setJson] = useState(values?.scaffoldParameters ?? "");
  const [fieldValues, setFieldValues] = useState<Record<string, string>>({});
  const [note, setNote] = useState<string | null>(null);
  // The JSON as typed last, for the schema's answer to start the fields from.
  const latestJson = useRef(json);
  useEffect(() => {
    latestJson.current = json;
  }, [json]);

  const option = scaffolds.find((o) => o.versionId === versionId);

  // The chosen version's schema; a version no option names (a template's
  // pin that isn't offered now) is edited as JSON.
  useEffect(() => {
    if (!option) return;
    let cancelled = false;
    fetch(
      `/orgs/${organizationId}/scaffolds/${option.versionId}?${scaffoldSourceQuery(option.source)}`,
      { cache: "no-store" },
    )
      .then(async (response) => {
        const body = (await response.json().catch(() => ({}))) as {
          parametersSchema?: unknown;
          detail?: string;
        };
        if (cancelled) return;
        if (!response.ok) {
          setSchema({
            status: "failed",
            versionId: option.versionId,
            message: body.detail ?? "Archeion didn't answer.",
          });
          return;
        }
        const fields = parameterFields(body.parametersSchema);
        setSchema({ status: "ready", versionId: option.versionId, fields });
        const parsed = parametersFromJson(latestJson.current);
        const start = fieldValuesOf(fields, parsed);
        setFieldValues(start.values);
        if (parsed === null || start.unknown.length > 0) {
          setMode("json");
          setNote(
            parsed === null
              ? "The parameters aren't a JSON object, so they're shown as JSON."
              : `The parameters name ${start.unknown.join(", ")}, which this version doesn't ask for, so they're shown as JSON.`,
          );
        } else {
          setMode("fields");
          setNote(null);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSchema({
            status: "failed",
            versionId: option.versionId,
            message: "Archeion didn't answer.",
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [option, organizationId]);

  const fields =
    schema.status === "ready" && schema.versionId === versionId
      ? schema.fields
      : null;
  const loading =
    option !== undefined &&
    !(
      (schema.status === "ready" || schema.status === "failed") &&
      schema.versionId === versionId
    );
  const failed =
    schema.status === "failed" && schema.versionId === versionId
      ? schema.message
      : null;
  const asFields = mode === "fields" && fields !== null;

  // What the form sends: the fields' parameters (a field Iris can't read is
  // sent as its text, for Archeion to refuse with its reason), or the JSON.
  const fromFields = useMemo(() => {
    if (!fields) return { text: "", error: null as string | null };
    const read = parametersOf(fields, fieldValues, placeholders);
    if ("parameters" in read) {
      const empty = Object.keys(read.parameters).length === 0;
      return {
        text: empty ? "" : JSON.stringify(read.parameters),
        error: null,
      };
    }
    const raw: Record<string, unknown> = {};
    for (const field of fields) {
      const text = (fieldValues[field.name] ?? "").trim();
      if (text) raw[field.name] = text;
    }
    return { text: JSON.stringify(raw), error: read.error };
  }, [fields, fieldValues, placeholders]);

  if (scaffolds.length === 0 && !current) {
    return null;
  }

  const choose = (next: string) => {
    setVersionId(next);
    setJson("");
    setFieldValues({});
    setNote(null);
    setMode("fields");
    if (!scaffolds.some((o) => o.versionId === next)) setMode("json");
  };

  const toJson = () => {
    setJson(
      fromFields.text
        ? JSON.stringify(JSON.parse(fromFields.text), null, 2)
        : "",
    );
    setMode("json");
    setNote(null);
  };

  const toFields = () => {
    if (!fields) return;
    const parsed = parametersFromJson(json);
    if (parsed === null) {
      setNote("Make the parameters a JSON object first.");
      return;
    }
    const start = fieldValuesOf(fields, parsed);
    if (start.unknown.length > 0) {
      setNote(
        `This version doesn't ask for ${start.unknown.join(", ")}: take them out of the JSON first.`,
      );
      return;
    }
    setFieldValues(start.values);
    setMode("fields");
    setNote(null);
  };

  return (
    <fieldset className="space-y-2 rounded border border-zinc-200 p-3 text-sm dark:border-zinc-800">
      <legend className="px-1">
        Starting point <span className="text-zinc-500">(optional)</span>
      </legend>
      <label className="block">
        Scaffold from
        <select
          name="scaffoldVersionId"
          value={versionId}
          onChange={(event) => choose(event.target.value)}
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
      {option?.description ? (
        <p className="text-xs text-zinc-500">{option.description}</p>
      ) : null}

      {versionId ? (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span>Parameters</span>
            {fields && fields.length > 0 ? (
              <button
                type="button"
                onClick={asFields ? toJson : toFields}
                className="text-xs text-indigo-600 hover:underline dark:text-indigo-400"
              >
                {asFields ? "Edit as JSON" : "Edit as fields"}
              </button>
            ) : null}
          </div>
          {loading ? (
            <p className="text-xs text-zinc-500">Reading its parameters…</p>
          ) : null}
          {failed ? (
            <p className="text-xs text-amber-700 dark:text-amber-400">
              Its parameters couldn&apos;t be read ({failed}): write them as
              JSON.
            </p>
          ) : null}
          {note ? (
            <p className="text-xs text-amber-700 dark:text-amber-400">{note}</p>
          ) : null}

          {asFields ? (
            fields.length === 0 ? (
              <p className="text-xs text-zinc-500">It takes no parameters.</p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {fields.map((field) => (
                  <ParameterInput
                    key={field.name}
                    field={field}
                    value={fieldValues[field.name] ?? ""}
                    placeholders={placeholders}
                    onChange={(value) =>
                      setFieldValues((all) => ({
                        ...all,
                        [field.name]: value,
                      }))
                    }
                  />
                ))}
              </div>
            )
          ) : null}
          {asFields ? (
            <>
              {fromFields.error ? (
                <p className="text-xs text-red-600 dark:text-red-400">
                  {fromFields.error}
                </p>
              ) : null}
              <input
                type="hidden"
                name="scaffoldParameters"
                value={fromFields.text}
              />
            </>
          ) : loading ? (
            <input type="hidden" name="scaffoldParameters" value={json} />
          ) : (
            <textarea
              name="scaffoldParameters"
              rows={4}
              placeholder={'{ "name": "Invoice" }'}
              value={json}
              onChange={(event) => setJson(event.target.value)}
              className={`${inputClass} font-mono text-xs`}
            />
          )}
        </div>
      ) : null}

      <label className="block">
        Path <span className="text-zinc-500">(optional)</span>
        <input
          name="scaffoldPath"
          placeholder="The repository's root, or app"
          defaultValue={values?.scaffoldPath}
          className={inputClass}
        />
      </label>
      <p className="text-xs text-zinc-500">
        Its files are written before the agent runs, which builds on them; in a
        repository they&apos;re committed first. The agent version needs a
        sandbox, and Archeion checks the parameters when the task is created.
        {placeholders
          ? " The parameters and the path can use the inputs' {{placeholders}} (a field holding only one keeps it, whatever its type); a project template extending one with a scaffold inherits it."
          : ""}
      </p>
    </fieldset>
  );
}

/** One parameter's input, by its kind; a template's number fields take a `{{placeholder}}` too. */
function ParameterInput({
  field,
  value,
  placeholders,
  onChange,
}: {
  field: ParameterField;
  value: string;
  placeholders: boolean;
  onChange: (value: string) => void;
}) {
  const label = (
    <>
      {field.label}
      {field.required ? null : (
        <span className="text-zinc-500"> (optional)</span>
      )}
    </>
  );
  const hint = field.description ? (
    <span className="block text-xs text-zinc-500">{field.description}</span>
  ) : null;
  if (field.kind === "boolean") {
    return (
      <label className="flex items-start gap-2 sm:col-span-2">
        <input
          type="checkbox"
          checked={value === "on"}
          onChange={(event) => onChange(event.target.checked ? "on" : "")}
          className="mt-1"
        />
        <span>
          {label}
          {hint}
        </span>
      </label>
    );
  }
  if (field.kind === "choice") {
    return (
      <label className="block">
        {label}
        <select
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className={inputClass}
        >
          {field.required ? null : <option value="">Its default</option>}
          {field.choices.map((choice) => (
            <option key={choice} value={choice}>
              {choice}
            </option>
          ))}
          {placeholders && value && !field.choices.includes(value) ? (
            <option value={value}>{value}</option>
          ) : null}
        </select>
        {hint}
      </label>
    );
  }
  if (field.kind === "json") {
    return (
      <label className="block sm:col-span-2">
        {label} <span className="text-zinc-500">(JSON)</span>
        <textarea
          rows={3}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className={`${inputClass} font-mono text-xs`}
        />
        {hint}
      </label>
    );
  }
  const numeric = field.kind === "number" || field.kind === "integer";
  return (
    <label className="block">
      {label}
      <input
        type={numeric && !placeholders ? "number" : "text"}
        inputMode={numeric ? "decimal" : undefined}
        step={field.kind === "integer" ? 1 : "any"}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={inputClass}
      />
      {hint}
    </label>
  );
}
