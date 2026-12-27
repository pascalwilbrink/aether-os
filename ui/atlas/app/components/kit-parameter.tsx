"use client";

import { inputClass } from "@aether-os/design";

import {
  parameterInput,
  type ModelChoice,
  type ParameterField,
} from "@/lib/kits";

/**
 * One of a starter kit's parameters as a form field (`parameterFields`),
 * named `parameter.<name>` for `parametersFrom`: text, numbers, a box, a
 * list, JSON, or a model of Pylon's catalogue. Uncontrolled: the form reads
 * it when it's sent. The kit form and the onboarding's project step.
 */
export function KitParameter({
  field,
  initial,
  models,
  inputName,
}: {
  field: ParameterField;
  /** The input's name, when it isn't one of the kit's parameters. */
  inputName?: string;
  /** What it starts with: the field's default, or what was sent. */
  initial: string;
  models: ModelChoice[] | null;
}) {
  const name = inputName ?? parameterInput(field.name);
  const hint = field.description ? (
    <span className="block text-xs text-zinc-500">{field.description}</span>
  ) : null;
  if (field.kind === "boolean") {
    return (
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          name={name}
          defaultChecked={initial === "on"}
          className="mt-1"
        />
        <span>
          {field.label}
          {hint}
        </span>
      </label>
    );
  }
  const label = (
    <>
      {field.label}
      {field.required ? null : (
        <span className="text-zinc-500"> (optional)</span>
      )}
    </>
  );
  if (field.kind === "model") {
    // Without Pylon's catalogue, typed as provider/model.
    if (!models) {
      return (
        <label className="block text-sm">
          {label}
          <input
            name={name}
            required={field.required}
            defaultValue={initial}
            placeholder="provider/model"
            className={`${inputClass} font-mono`}
          />
          <span className="block text-xs text-zinc-500">
            The model catalogue isn&apos;t available: type the provider and the
            model, as provider/model.
          </span>
        </label>
      );
    }
    const providers = [...new Set(models.map((model) => model.provider))];
    return (
      <label className="block text-sm">
        {label}
        <select
          name={name}
          required={field.required}
          defaultValue={initial}
          className={inputClass}
        >
          <option value="">Choose…</option>
          {providers.map((provider) => (
            <optgroup key={provider} label={provider}>
              {models
                .filter((model) => model.provider === provider)
                .map((model) => (
                  <option key={model.value} value={model.value}>
                    {model.label}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
        {hint}
      </label>
    );
  }
  if (field.kind === "choice") {
    return (
      <label className="block text-sm">
        {label}
        <select
          name={name}
          required={field.required}
          defaultValue={initial}
          className={inputClass}
        >
          {field.required ? null : <option value="">Default</option>}
          {field.choices.map((choice) => (
            <option key={choice} value={choice}>
              {choice}
            </option>
          ))}
        </select>
        {hint}
      </label>
    );
  }
  if (field.kind === "json") {
    return (
      <label className="block text-sm">
        {label} <span className="text-zinc-500">(JSON)</span>
        <textarea
          name={name}
          required={field.required}
          rows={3}
          defaultValue={initial}
          className={`${inputClass} font-mono`}
        />
        {hint}
      </label>
    );
  }
  return (
    <label className="block text-sm">
      {label}
      <input
        name={name}
        required={field.required}
        type={field.kind === "text" ? "text" : "number"}
        step={field.kind === "number" ? "any" : undefined}
        defaultValue={initial}
        className={inputClass}
      />
      {hint}
    </label>
  );
}
