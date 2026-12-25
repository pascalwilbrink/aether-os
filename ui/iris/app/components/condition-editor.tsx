"use client";

import { useState } from "react";

import { inputClass } from "@aether-os/design";

import {
  CONDITION_TESTS,
  conditionOf,
  conditionRows,
  parseCondition,
  type ConditionRow,
  type ConditionRows,
} from "@/lib/automations";

const EMPTY_ROW: ConditionRow = { field: "", test: "equals", value: "" };

/**
 * A condition of Kairos's (an event trigger's `when`, a workflow's event
 * step or branch case): rows of field, test and value, all or any of them.
 * `onChange` gets the condition as JSON ("" for none). A condition deeper
 * than rows can show (made through the API or in the JSON) is edited as
 * its JSON.
 */
export function ConditionEditor({
  start,
  onChange,
  fields,
  listId,
  legend,
  emptyHint,
  fieldsHint,
}: {
  /** The condition as JSON, or "". */
  start: string;
  onChange: (json: string) => void;
  /** The fields offered for a row. */
  fields: { name: string; description?: string }[];
  /** The datalist's ID: unique on the page. */
  listId: string;
  legend: string;
  /** What no rows mean, e.g. "on every such event". */
  emptyHint: string;
  /** A line under the rows. */
  fieldsHint?: string;
}) {
  const parsed = parseCondition(start);
  const initial = "error" in parsed ? null : conditionRows(parsed.when);
  const [rows, setRowsState] = useState<ConditionRows | null>(initial);
  const [json, setJson] = useState(start);

  const setRows = (next: ConditionRows) => {
    setRowsState(next);
    const condition = conditionOf(next);
    onChange(condition ? JSON.stringify(condition) : "");
  };
  const update = (index: number, change: Partial<ConditionRow>) =>
    rows &&
    setRows({
      ...rows,
      rows: rows.rows.map((row, at) =>
        at === index ? { ...row, ...change } : row,
      ),
    });

  if (!rows) {
    return (
      <label className="block text-sm">
        {legend}{" "}
        <span className="text-zinc-500">(Kairos&apos;s condition, as JSON)</span>
        <textarea
          rows={5}
          value={json}
          onChange={(change) => {
            setJson(change.target.value);
            onChange(change.target.value);
          }}
          spellCheck={false}
          className={`${inputClass} font-mono text-xs`}
        />
        <span className="mt-1 block text-xs text-zinc-500">
          It&apos;s more than rows can show (all, any and not nested). Empty:{" "}
          {emptyHint}.
        </span>
      </label>
    );
  }
  return (
    <fieldset className="space-y-2 text-sm">
      <legend>
        {legend}{" "}
        <span className="text-zinc-500">(no rows: {emptyHint})</span>
      </legend>
      {rows.rows.length > 1 ? (
        <select
          aria-label="All or any"
          value={rows.mode}
          onChange={(change) =>
            setRows({ ...rows, mode: change.target.value as "all" | "any" })
          }
          className={`${inputClass} w-auto`}
        >
          <option value="all">All of these hold</option>
          <option value="any">Any of these holds</option>
        </select>
      ) : null}
      <datalist id={listId}>
        {fields.map((field) => (
          <option key={field.name} value={field.name}>
            {field.description}
          </option>
        ))}
      </datalist>
      {rows.rows.map((row, index) => (
        <div key={index} className="flex flex-wrap items-center gap-2">
          <input
            aria-label="Field"
            list={listId}
            value={row.field}
            onChange={(change) => update(index, { field: change.target.value })}
            placeholder={fields[0]?.name ?? "field"}
            className={`${inputClass} w-56 font-mono`}
          />
          <select
            aria-label="Test"
            value={row.test}
            onChange={(change) =>
              update(index, {
                test: change.target.value as ConditionRow["test"],
              })
            }
            className={`${inputClass} w-auto`}
          >
            {CONDITION_TESTS.map((test) => (
              <option key={test.value} value={test.value}>
                {test.label}
              </option>
            ))}
          </select>
          {row.test === "exists" || row.test === "missing" ? null : (
            <input
              aria-label="Value"
              value={row.value}
              onChange={(change) =>
                update(index, { value: change.target.value })
              }
              placeholder={row.test === "in" ? "done, cancelled" : "value"}
              className={`${inputClass} w-48`}
            />
          )}
          <button
            type="button"
            onClick={() =>
              setRows({
                ...rows,
                rows: rows.rows.filter((_, at) => at !== index),
              })
            }
            className="text-xs underline"
          >
            Remove
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() => setRows({ ...rows, rows: [...rows.rows, EMPTY_ROW] })}
        className="text-xs underline"
      >
        Add a test
      </button>
      {fieldsHint ? (
        <p className="text-xs text-zinc-500">{fieldsHint}</p>
      ) : null}
    </fieldset>
  );
}
