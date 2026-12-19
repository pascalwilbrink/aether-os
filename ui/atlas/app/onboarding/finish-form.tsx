"use client";

import type { ReactNode } from "react";

import { completeAction } from "./actions";
import { StepForm } from "./step-form";

export function FinishForm({
  id,
  back,
  children,
}: {
  id: string;
  back?: string;
  children: ReactNode;
}) {
  return (
    <StepForm
      check={() => null}
      submit={() => completeAction(id)}
      submitLabel="Finish and open Atlas"
      pendingLabel="Finishing…"
      back={back}
    >
      {children}
    </StepForm>
  );
}
