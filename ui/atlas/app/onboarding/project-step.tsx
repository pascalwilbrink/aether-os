"use client";

import { useState } from "react";

import { namedError } from "@/lib/onboarding";

import { projectAction } from "./actions";
import { NameFields } from "./name-fields";
import { StepForm, type StepProps } from "./step-form";
import { FIELD, LABEL } from "./styles";

export function ProjectStep({
  id,
  back,
  maySkip,
  departments,
}: StepProps & { departments: { key: string; name: string }[] }) {
  const [named, setNamed] = useState({ name: "", slug: "" });
  const [description, setDescription] = useState("");
  const [departmentKey, setDepartmentKey] = useState("");
  return (
    <StepForm
      check={() => namedError("project", named)}
      submit={() =>
        projectAction(id, {
          name: named.name.trim(),
          slug: named.slug,
          description: description.trim(),
          departmentKey: departmentKey || null,
        })
      }
      pendingLabel="Creating…"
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
    </StepForm>
  );
}
