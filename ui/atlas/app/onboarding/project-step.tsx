"use client";

import { useRef, useState } from "react";

import {
  modelFrom,
  parametersFrom,
  SETUP_AGENT_MODEL,
  type ModelChoice,
  type ParameterField,
} from "@/lib/kits";
import { namedError } from "@/lib/onboarding";

import { KitParameter } from "../components/kit-parameter";
import { projectAction } from "./actions";
import { NameFields } from "./name-fields";
import { StepForm, type StepProps } from "./step-form";
import { FIELD, LABEL } from "./styles";

type SetupAgent = {
  modelProvider: string;
  model: string;
  sandboxImage?: string;
};

const SETUP_AGENT_INPUT = "setupAgent.model";
const SANDBOX_IMAGE_INPUT = "setupAgent.sandboxImage";

/** A kit the first project can start from. */
export interface KitOption {
  /** It writes files and names no agent for its setup task: one is made. */
  needsSetupAgent: boolean;
  versionId: string;
  name: string;
  version: string;
  description: string;
  shared: boolean;
  fields: ParameterField[];
}

/**
 * The first project: its name, slug, description and department, and what
 * it starts from: nothing, or a starter kit (its parameters as fields), whose
 * plan Initium applies with the person's token (an agent with its skill and
 * automation, say). A kit that writes files gets a setup task, run as a
 * service account Initium makes and, when the kit names no agent for it, by
 * a setup agent on the model chosen here (Archeion's `setup-agent`).
 */
export function ProjectStep({
  id,
  back,
  maySkip,
  departments,
  kits,
  models,
}: StepProps & {
  departments: { key: string; name: string }[];
  /** Null when Archeion doesn't answer: the project starts empty. */
  kits: KitOption[] | null;
  models: ModelChoice[] | null;
}) {
  const [named, setNamed] = useState({ name: "", slug: "" });
  const [description, setDescription] = useState("");
  const [departmentKey, setDepartmentKey] = useState("");
  const [kitId, setKitId] = useState("");
  const parameters = useRef<HTMLFieldSetElement>(null);
  const kit = kits?.find((k) => k.versionId === kitId) ?? null;

  const formData = () => {
    const form = parameters.current?.form;
    return form ? new FormData(form) : new FormData();
  };
  const readParameters = () => {
    if (!kit) return { parameters: {} };
    const data = formData();
    return parametersFrom(kit.fields, (name) => String(data.get(name) ?? ""));
  };
  /** The setup agent asked for, when the kit needs one. */
  const readSetupAgent = ():
    | { setupAgent: SetupAgent | null }
    | { error: string } => {
    if (!kit?.needsSetupAgent) return { setupAgent: null };
    const data = formData();
    const model = modelFrom(String(data.get(SETUP_AGENT_INPUT) ?? ""));
    if (!model) return { error: "Choose the setup agent's model." };
    const sandboxImage = String(data.get(SANDBOX_IMAGE_INPUT) ?? "").trim();
    return {
      setupAgent: { ...model, ...(sandboxImage ? { sandboxImage } : {}) },
    };
  };

  return (
    <StepForm
      check={() => {
        const read = readParameters();
        const agent = readSetupAgent();
        return (
          namedError("project", named) ??
          ("error" in read ? read.error : null) ??
          ("error" in agent ? agent.error : null)
        );
      }}
      submit={() => {
        const read = readParameters();
        const agent = readSetupAgent();
        return projectAction(id, {
          name: named.name.trim(),
          slug: named.slug,
          description: description.trim(),
          departmentKey: departmentKey || null,
          starterKit:
            kit && "parameters" in read && "setupAgent" in agent
              ? {
                  versionId: kit.versionId,
                  parameters: read.parameters,
                  setupAgent: agent.setupAgent,
                }
              : null,
        });
      }}
      pendingLabel={
        kit ? "Creating the project and the kit’s resources…" : "Creating…"
      }
      back={back}
      skip={maySkip ? { id, step: "project" } : undefined}
    >
      <NameFields
        what="Project"
        placeholder="e.g. Customer portal"
        value={named}
        onChange={setNamed}
      />
      <label className={LABEL}>
        Description
        <textarea
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          rows={3}
          maxLength={2000}
          placeholder="What is this project about?"
          className={FIELD}
        />
      </label>
      {departments.length > 0 ? (
        <label className={LABEL}>
          Department
          <select
            value={departmentKey}
            onChange={(event) => setDepartmentKey(event.target.value)}
            className={FIELD}
          >
            <option value="">No department</option>
            {departments.map(({ key, name }) => (
              <option key={key} value={key}>
                {name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {kits && kits.length > 0 ? (
        <div className="space-y-4">
          <label className={LABEL}>
            Start from
            <select
              value={kitId}
              onChange={(event) => setKitId(event.target.value)}
              className={FIELD}
            >
              <option value="">An empty project</option>
              {kits.map((option) => (
                <option key={option.versionId} value={option.versionId}>
                  {option.name} ({option.version}
                  {option.shared ? ", shared" : ""})
                </option>
              ))}
            </select>
          </label>
          {kit ? (
            <fieldset
              ref={parameters}
              key={kit.versionId}
              className="space-y-3 rounded-xl border border-zinc-200 p-4 dark:border-zinc-800"
            >
              <legend className="px-1 text-sm font-medium">{kit.name}</legend>
              {kit.description ? (
                <p className="text-sm text-zinc-500">{kit.description}</p>
              ) : null}
              {kit.fields.map((field) => (
                <KitParameter
                  key={field.name}
                  field={field}
                  initial={field.initial}
                  models={models}
                />
              ))}
              {kit.needsSetupAgent ? (
                <div className="space-y-3 border-t border-zinc-200 pt-3 dark:border-zinc-800">
                  <p className="text-sm text-zinc-500">
                    This kit writes files. Aether-os makes a service account and
                    a setup agent for it, and starts a task that finishes the
                    setup in the new project. The task uses the model key you
                    connected.
                  </p>
                  <KitParameter
                    field={SETUP_AGENT_MODEL}
                    initial=""
                    models={models}
                    inputName={SETUP_AGENT_INPUT}
                  />
                  <label className={LABEL}>
                    The setup agent’s sandbox image (optional)
                    <input
                      name={SANDBOX_IMAGE_INPUT}
                      maxLength={200}
                      placeholder="The default image"
                      className={FIELD}
                    />
                  </label>
                </div>
              ) : null}
            </fieldset>
          ) : null}
        </div>
      ) : null}
    </StepForm>
  );
}
