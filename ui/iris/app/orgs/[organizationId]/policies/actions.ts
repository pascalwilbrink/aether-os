"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import { ApiError } from "@/lib/api/http";
import { messageOf as baseMessageOf } from "@/lib/api/messages";
import {
  archivePolicySet,
  checkPolicySetVersion,
  createPolicySet,
  createPolicySetVersion,
  deprecatePolicySetVersion,
  publishPolicySetVersion,
  updatePolicySetVersion,
} from "@/lib/api/themis";
import { requireOrganization } from "@/lib/auth/current";
import { valuesOf } from "@/lib/forms";
import {
  type PolicyProblem,
  type PolicySetScope,
  policyVersionFromForm,
} from "@/lib/policies";

/** What a form shows after a submit. */
export interface FormState {
  error?: string;
  notice?: string;
  values?: Record<string, string>;
  /** OPA's problems with a version, after a check or a refused publish. */
  problems?: PolicyProblem[];
  /** Whether the last check passed. */
  passed?: boolean;
}

/** Where a policy set's page lives. */
export interface PolicySetRef {
  organizationId: string;
  policySetId: string;
}

/** A version of a set. */
export interface PolicyVersionRef extends PolicySetRef {
  versionId: string;
}

const setPath = ({ organizationId, policySetId }: PolicySetRef) =>
  `/orgs/${organizationId}/policies/${policySetId}`;

const messageOf = (error: unknown) =>
  baseMessageOf(error, {
    FORBIDDEN:
      "You aren't allowed to change these policies: the organization's owners and admins (and a project's admins, for its sets) are.",
    ORGANIZATION_SUSPENDED: "The organization is suspended.",
    PROJECT_ARCHIVED: "The project is archived.",
    POLICY_SET_ARCHIVED: "This policy set is archived: it can't change.",
    POLICY_SET_VERSION_CONFLICT:
      "Someone changed this policy set at the same time. Try again.",
    POLICY_SET_VERSION_INVALID_TRANSITION:
      "That isn't possible in the version's status.",
    POLICY_SET_VERSION_NOT_DRAFT: "Only a draft can be changed.",
    POLICY_CHECK_FAILED: "OPA found problems: the version wasn't published.",
  });

/** Creates a policy set, then opens it for its first version. */
export async function createPolicySetAction(
  organizationId: string,
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await requireOrganization(
    organizationId,
    `/orgs/${organizationId}/policies`,
  );
  const values = valuesOf(form);
  const name = (values.name ?? "").trim();
  const scope = values.scope as PolicySetScope;
  const projectId = (values.projectId ?? "").trim();
  if (!name) return { error: "Give the policy set a name.", values };
  if (!["organization", "project", "agent"].includes(scope))
    return { error: "Choose what it applies to.", values };
  if (scope === "project" && !projectId)
    return { error: "Choose the project it applies to.", values };
  let policySetId: string;
  try {
    policySetId = (
      await createPolicySet(session.accessToken, organizationId, {
        name,
        description: (values.description ?? "").trim(),
        scope,
        ...(scope === "project" ? { projectId } : {}),
      })
    ).id;
  } catch (error) {
    return { error: messageOf(error), values };
  }
  redirect(setPath({ organizationId, policySetId }));
}

/** A new draft version; or, with `versionId`, a draft's modules and params replaced. */
export async function savePolicyVersionAction(
  ref: PolicySetRef & { versionId?: string },
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await requireOrganization(ref.organizationId, setPath(ref));
  const values = valuesOf(form);
  const parsed = policyVersionFromForm(values);
  if ("error" in parsed) return { error: parsed.error, values };
  try {
    const saved = ref.versionId
      ? await updatePolicySetVersion(
          session.accessToken,
          ref.organizationId,
          ref.policySetId,
          ref.versionId,
          parsed.request,
        )
      : await createPolicySetVersion(
          session.accessToken,
          ref.organizationId,
          ref.policySetId,
          parsed.request,
        );
    const check = await checkPolicySetVersion(
      session.accessToken,
      ref.organizationId,
      ref.policySetId,
      saved.id,
    );
    refresh();
    return check.passed
      ? {
          notice: `Version ${saved.version} saved as a draft. OPA's checks pass: it can be published.`,
          passed: true,
        }
      : {
          notice: `Version ${saved.version} saved as a draft, but OPA found problems:`,
          problems: check.problems,
          passed: false,
          values,
        };
  } catch (error) {
    return { error: messageOf(error), values };
  }
}

/** OPA's checks on a version, without publishing it. */
export async function checkPolicyVersionAction(
  ref: PolicyVersionRef,
): Promise<FormState> {
  const session = await requireOrganization(ref.organizationId, setPath(ref));
  try {
    const check = await checkPolicySetVersion(
      session.accessToken,
      ref.organizationId,
      ref.policySetId,
      ref.versionId,
    );
    return { passed: check.passed, problems: check.problems };
  } catch (error) {
    return { error: messageOf(error) };
  }
}

/** Publishes a version (checked by OPA first); a refusal shows OPA's problems. */
export async function publishPolicyVersionAction(
  ref: PolicyVersionRef,
): Promise<FormState> {
  const session = await requireOrganization(ref.organizationId, setPath(ref));
  try {
    await publishPolicySetVersion(
      session.accessToken,
      ref.organizationId,
      ref.policySetId,
      ref.versionId,
    );
  } catch (error) {
    if (error instanceof ApiError && error.code === "POLICY_CHECK_FAILED") {
      // The problems themselves come from a check (the same one Themis ran).
      const check = await checkPolicySetVersion(
        session.accessToken,
        ref.organizationId,
        ref.policySetId,
        ref.versionId,
      ).catch(() => null);
      return {
        error: messageOf(error),
        problems: check?.problems,
        passed: false,
      };
    }
    return { error: messageOf(error) };
  }
  refresh();
  return {};
}

export async function deprecatePolicyVersionAction(
  ref: PolicyVersionRef,
): Promise<FormState> {
  const session = await requireOrganization(ref.organizationId, setPath(ref));
  try {
    await deprecatePolicySetVersion(
      session.accessToken,
      ref.organizationId,
      ref.policySetId,
      ref.versionId,
    );
  } catch (error) {
    return { error: messageOf(error) };
  }
  refresh();
  return {};
}

export async function archivePolicySetAction(
  ref: PolicySetRef,
): Promise<FormState> {
  const session = await requireOrganization(ref.organizationId, setPath(ref));
  try {
    await archivePolicySet(
      session.accessToken,
      ref.organizationId,
      ref.policySetId,
    );
  } catch (error) {
    return { error: messageOf(error) };
  }
  refresh();
  return {};
}
