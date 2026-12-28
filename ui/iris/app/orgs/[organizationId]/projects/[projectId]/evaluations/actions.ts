"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import {
  cancelEvaluation,
  cancelEvaluationComparison,
  createEvaluation,
  createEvaluationComparison,
} from "@/lib/api/kriterion";
import { messageOf as baseMessageOf } from "@/lib/api/messages";
import { requireOrganization } from "@/lib/auth/current";
import { comparisonFromForm, evaluationFromForm } from "@/lib/evaluations";
import { valuesOf } from "@/lib/forms";

/** What a form shows after a submit. */
export interface FormState {
  error?: string;
  values?: Record<string, string>;
}

export interface ProjectRef {
  organizationId: string;
  projectId: string;
}

const evaluationsPath = ({ organizationId, projectId }: ProjectRef) =>
  `/orgs/${organizationId}/projects/${projectId}/evaluations`;

const messageOf = (error: unknown) =>
  baseMessageOf(error, {
    FORBIDDEN:
      "You aren't allowed to start or cancel evaluations in this project (it takes task:create, or task:cancel).",
    ORGANIZATION_SUSPENDED: "The organization is suspended.",
    SUITE_ARCHIVED: "The suite is archived.",
    EVALUATION_TOO_LARGE:
      "Too many tasks: cases × repetitions is at most 100. Use fewer repetitions.",
    EVALUATION_COMPLETED: "The evaluation has already finished.",
    COMPARISON_COMPLETED: "The comparison has already finished.",
    AGENT_VERSION_INVALID:
      "Hephaestus refused the agent version: only a published or deprecated version can be evaluated.",
    TOO_MANY_REQUESTS:
      "You've started many evaluations in the last hour (10 at most). Try again later.",
  });

/** Starts an evaluation (one task per case and repetition), then opens it. */
export async function startEvaluationAction(
  ref: ProjectRef,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await requireOrganization(
    ref.organizationId,
    evaluationsPath(ref),
  );
  const values = valuesOf(form);
  const parsed = evaluationFromForm(values);
  if ("error" in parsed) return { error: parsed.error, values };
  let evaluationId: string;
  try {
    evaluationId = (
      await createEvaluation(
        session.accessToken,
        ref.organizationId,
        ref.projectId,
        parsed.request,
        values.idempotencyKey || crypto.randomUUID(),
      )
    ).id;
  } catch (error) {
    return { error: messageOf(error), values };
  }
  redirect(`${evaluationsPath(ref)}/${evaluationId}`);
}

/** Cancels it: its unfinished tasks are cancelled through Hephaestus. */
export async function cancelEvaluationAction(
  ref: ProjectRef & { evaluationId: string },
): Promise<FormState> {
  const session = await requireOrganization(
    ref.organizationId,
    `${evaluationsPath(ref)}/${ref.evaluationId}`,
  );
  try {
    await cancelEvaluation(
      session.accessToken,
      ref.organizationId,
      ref.projectId,
      ref.evaluationId,
    );
  } catch (error) {
    return { error: messageOf(error) };
  }
  refresh();
  return {};
}

/** Starts a comparison of two versions on a suite, then opens it. */
export async function startComparisonAction(
  ref: ProjectRef,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await requireOrganization(
    ref.organizationId,
    evaluationsPath(ref),
  );
  const values = valuesOf(form);
  const parsed = comparisonFromForm(values);
  if ("error" in parsed) return { error: parsed.error, values };
  let comparisonId: string;
  try {
    comparisonId = (
      await createEvaluationComparison(
        session.accessToken,
        ref.organizationId,
        ref.projectId,
        parsed.request,
        values.idempotencyKey || crypto.randomUUID(),
      )
    ).id;
  } catch (error) {
    return { error: messageOf(error), values };
  }
  redirect(`${evaluationsPath(ref)}/comparisons/${comparisonId}`);
}

/** Cancels a comparison and both its evaluations. */
export async function cancelComparisonAction(
  ref: ProjectRef & { comparisonId: string },
): Promise<FormState> {
  const session = await requireOrganization(
    ref.organizationId,
    `${evaluationsPath(ref)}/comparisons/${ref.comparisonId}`,
  );
  try {
    await cancelEvaluationComparison(
      session.accessToken,
      ref.organizationId,
      ref.projectId,
      ref.comparisonId,
    );
  } catch (error) {
    return { error: messageOf(error) };
  }
  refresh();
  return {};
}
