"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import {
  archiveSuite,
  createSuite,
  createSuiteVersion,
  createSuiteVersionFromTasks,
} from "@/lib/api/kriterion";
import { messageOf as baseMessageOf } from "@/lib/api/messages";
import { requireOrganization } from "@/lib/auth/current";
import {
  fromTasksSummary,
  suiteFromTasksOf,
  suiteVersionFromForm,
} from "@/lib/evaluations";
import { valuesOf } from "@/lib/forms";

/** What a form shows after a submit. */
export interface FormState {
  error?: string;
  notice?: string;
  /** Lines under the notice (tasks skipped and why). */
  details?: string[];
  values?: Record<string, string>;
}

export interface SuiteRef {
  organizationId: string;
  suiteId: string;
}

const suitePath = ({ organizationId, suiteId }: SuiteRef) =>
  `/orgs/${organizationId}/suites/${suiteId}`;

const messageOf = (error: unknown) =>
  baseMessageOf(error, {
    FORBIDDEN:
      "You aren't allowed to change suites: the organization's owners and admins are.",
    ORGANIZATION_SUSPENDED: "The organization is suspended.",
    SUITE_ARCHIVED: "This suite is archived: it can't get new versions.",
    SUITE_VERSION_INVALID: "Kriterion refused the cases.",
    EVALUATOR_VERSION_NOT_USABLE:
      "A judge check names an evaluator without a published version.",
  });

/** Creates a suite, then opens it for its first version. */
export async function createSuiteAction(
  organizationId: string,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await requireOrganization(
    organizationId,
    `/orgs/${organizationId}/suites`,
  );
  const values = valuesOf(form);
  const name = (values.name ?? "").trim();
  if (!name) return { error: "Give the suite a name.", values };
  let suiteId: string;
  try {
    suiteId = (
      await createSuite(session.accessToken, organizationId, {
        name,
        description: (values.description ?? "").trim(),
      })
    ).id;
  } catch (error) {
    return { error: messageOf(error), values };
  }
  redirect(suitePath({ organizationId, suiteId }));
}

/** A new version of the suite's cases (versions never change). */
export async function createSuiteVersionAction(
  ref: SuiteRef,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await requireOrganization(ref.organizationId, suitePath(ref));
  const values = valuesOf(form);
  const parsed = suiteVersionFromForm(values);
  if ("error" in parsed) return { error: parsed.error, values };
  try {
    const created = await createSuiteVersion(
      session.accessToken,
      ref.organizationId,
      ref.suiteId,
      parsed.request,
    );
    refresh();
    return {
      notice: `Version ${created.version} saved: new evaluations of the suite use it.`,
    };
  } catch (error) {
    // Kriterion's message says which case and what (its detail).
    const message = messageOf(error);
    return {
      error:
        error instanceof Error && message === "Kriterion refused the cases."
          ? `${message} ${error.message}`
          : message,
      values,
    };
  }
}

/** A new version whose cases are tasks' briefs (docs/skill-evolution.md). */
export async function createSuiteFromTasksAction(
  ref: SuiteRef,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await requireOrganization(ref.organizationId, suitePath(ref));
  const values = valuesOf(form);
  const parsed = suiteFromTasksOf(values);
  if ("error" in parsed) return { error: parsed.error, values };
  try {
    const result = await createSuiteVersionFromTasks(
      session.accessToken,
      ref.organizationId,
      ref.suiteId,
      parsed.request,
    );
    refresh();
    const summary = fromTasksSummary(result);
    return { notice: summary.notice, details: summary.skipped };
  } catch (error) {
    const message = messageOf(error);
    return {
      error:
        error instanceof Error && message === "Kriterion refused the cases."
          ? `None of the tasks could be a case. ${error.message}`
          : message,
      values,
    };
  }
}

export async function archiveSuiteAction(ref: SuiteRef): Promise<FormState> {
  const session = await requireOrganization(ref.organizationId, suitePath(ref));
  try {
    await archiveSuite(session.accessToken, ref.organizationId, ref.suiteId);
  } catch (error) {
    return { error: messageOf(error) };
  }
  refresh();
  return {};
}
