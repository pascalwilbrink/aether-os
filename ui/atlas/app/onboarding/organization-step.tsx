"use client";

import { useState } from "react";

import { namedError } from "@/lib/onboarding";

import { organizationAction } from "./actions";
import { NameFields } from "./name-fields";
import { StepForm } from "./step-form";

export function OrganizationStep({
  name,
  slug,
}: {
  name: string;
  slug: string;
}) {
  const [value, setValue] = useState({ name, slug });
  return (
    <StepForm
      check={() => namedError("organization", value)}
      submit={() => organizationAction({ ...value, name: value.name.trim() })}
      submitLabel="Create organization"
      pendingLabel="Creating…"
    >
      <NameFields
        what="Organization"
        placeholder="e.g. Acme Corporation"
        value={value}
        onChange={setValue}
      />
      <p className="text-sm text-zinc-500">
        The organization is created when you continue. Every other step can be
        skipped and done later.
      </p>
    </StepForm>
  );
}
