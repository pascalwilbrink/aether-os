"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import {
  archiveEvaluator,
  createEvaluator,
  createEvaluatorVersion,
  deprecateEvaluatorVersion,
  publishEvaluatorVersion,
} from "@/lib/api/kriterion";
import { messageOf as baseMessageOf } from "@/lib/api/messages";
import { requireOrganization } from "@/lib/auth/current";
import { evaluatorVersionFromForm } from "@/lib/evaluations";
import { valuesOf } from "@/lib/forms";

/** What a form shows after a submit. */
export interface FormState {
  error?: string;
  notice?: string;
  values?: Record<string, string>;
}

export interface EvaluatorRef {
  organizationId: string;
  evaluatorId: string;
}

const evaluatorPath = ({ organizationId, evaluatorId }: EvaluatorRef) =>
  `/orgs/${organizationId}/evaluators/${evaluatorId}`;

const messageOf = (error: unknown) =>
  baseMessageOf(error, {
    FORBIDDEN:
      "You aren't allowed to change evaluators: the organization's owners and admins are.",
    ORGANIZATION_SUSPENDED: "The organization is suspended.",
    EVALUATOR_ARCHIVED: "This evaluator is archived: it can't change.",
    EVALUATOR_VERSION_CONFLICT:
      "Someone changed this evaluator at the same time. Try again.",
    EVALUATOR_VERSION_INVALID_TRANSITION:
      "That isn't possible in the version's status.",
    JUDGE_MODEL_REFUSED:
      "Pylon doesn't offer that model for judging (not in the catalogue, or not allowed by policy).",
  });

/** Creates an evaluator, then opens it for its first version. */
export async function createEvaluatorAction(
  organizationId: string,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await requireOrganization(
    organizationId,
    `/orgs/${organizationId}/evaluators`,
  );
  const values = valuesOf(form);
  const name = (values.name ?? "").trim();
  if (!name) return { error: "Give the evaluator a name.", values };
  let evaluatorId: string;
  try {
    evaluatorId = (
      await createEvaluator(session.accessToken, organizationId, {
        name,
        description: (values.description ?? "").trim(),
      })
    ).id;
  } catch (error) {
    return { error: messageOf(error), values };
  }
  redirect(evaluatorPath({ organizationId, evaluatorId }));
}

/** A new version (versions never change), published at once when asked. */
export async function createEvaluatorVersionAction(
  ref: EvaluatorRef,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await requireOrganization(
    ref.organizationId,
    evaluatorPath(ref),
  );
  const values = valuesOf(form);
  const parsed = evaluatorVersionFromForm(values);
  if ("error" in parsed) return { error: parsed.error, values };
  try {
    const created = await createEvaluatorVersion(
      session.accessToken,
      ref.organizationId,
      ref.evaluatorId,
      parsed.request,
    );
    if (values.publish === "on") {
      try {
        await publishEvaluatorVersion(
          session.accessToken,
          ref.organizationId,
          ref.evaluatorId,
          created.id,
        );
      } catch (error) {
        refresh();
        return {
          error: `Version ${created.version} was saved as a draft, but not published: ${messageOf(error)}`,
        };
      }
    }
    refresh();
    return {
      notice:
        values.publish === "on"
          ? `Version ${created.version} is published: new judge checks use it.`
          : `Version ${created.version} saved as a draft.`,
    };
  } catch (error) {
    return { error: messageOf(error), values };
  }
}

const versionAction =
  (
    change: typeof publishEvaluatorVersion,
  ): ((ref: EvaluatorRef & { versionId: string }) => Promise<FormState>) =>
  async (ref) => {
    const session = await requireOrganization(
      ref.organizationId,
      evaluatorPath(ref),
    );
    try {
      await change(
        session.accessToken,
        ref.organizationId,
        ref.evaluatorId,
        ref.versionId,
      );
    } catch (error) {
      return { error: messageOf(error) };
    }
    refresh();
    return {};
  };

export async function publishEvaluatorVersionAction(
  ref: EvaluatorRef & { versionId: string },
): Promise<FormState> {
  return versionAction(publishEvaluatorVersion)(ref);
}

export async function deprecateEvaluatorVersionAction(
  ref: EvaluatorRef & { versionId: string },
): Promise<FormState> {
  return versionAction(deprecateEvaluatorVersion)(ref);
}

export async function archiveEvaluatorAction(
  ref: EvaluatorRef,
): Promise<FormState> {
  const session = await requireOrganization(
    ref.organizationId,
    evaluatorPath(ref),
  );
  try {
    await archiveEvaluator(
      session.accessToken,
      ref.organizationId,
      ref.evaluatorId,
    );
  } catch (error) {
    return { error: messageOf(error) };
  }
  refresh();
  return {};
}
